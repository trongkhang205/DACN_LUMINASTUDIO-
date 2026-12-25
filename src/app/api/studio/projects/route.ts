import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { getImageGenCapabilities } from "@/lib/studio/image-gen";
import { z } from "zod";

const CreateProjectSchema = z.object({
  title: z.string().trim().min(1, "Vui lòng nhập tên bộ truyện tranh").max(200),
  description: z.string().trim().max(100_000).optional(),
  workType: z
    .enum(["COMIC_ADAPTATION", "COMIC_ORIGINAL", "NOVEL_ORIGINAL", "CHARACTER_PACK"])
    .optional(),
  sourceType: z.enum(["NOVEL", "PROMPT", "MANUAL"]).optional(),
  artStyle: z.string().trim().min(1).max(40).default("manhwa_color"),
  sourceStoryId: z.string().trim().optional().nullable(),
  isPublic: z.boolean().optional().default(false),
});

export async function GET(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json(
        { success: false, message: "Vui lòng đăng nhập để mở không gian sáng tạo Studio." },
        { status: 401 }
      );
    }

    const userId = (session.user as { id?: string }).id;
    if (!userId) {
      return NextResponse.json({ success: false, message: "Phiên đăng nhập không hợp lệ." }, { status: 401 });
    }

    const { searchParams } = new URL(req.url);
    const workTypeFilter = searchParams.get("workType");

    if (searchParams.get("view") === "summary") {
      const options = z.object({
        page:z.coerce.number().int().min(1).max(1_000_000).default(1),
        pageSize:z.coerce.number().int().min(1).max(50).default(20),
        q:z.string().trim().max(200).default(""),
      }).safeParse(Object.fromEntries(searchParams));
      if (!options.success) return NextResponse.json({success:false,code:"INVALID_PAGINATION",message:"Tham số phân trang không hợp lệ."},{status:400});
      const {page,pageSize,q}=options.data;
      const type=workTypeFilter && workTypeFilter!=="all" ? workTypeFilter : undefined;
      const base={userId,...(q ? {OR:[{title:{contains:q}},{description:{contains:q}},{sourceStory:{title:{contains:q}}}]} : {})};
      const [items,groups,capabilities]=await Promise.all([
        prisma.studioProject.findMany({
          where:{...base,workType:type},take:pageSize,skip:(page-1)*pageSize,
          orderBy:[{updatedAt:"desc"},{id:"desc"}],
          select:{
            id:true,title:true,coverUrl:true,workType:true,artStyle:true,isPublic:true,views:true,
            updatedAt:true,publishedStoryId:true,sourceStoryId:true,sourceStory:{select:{id:true,title:true}},
            _count:{select:{pages:true,comicChapters:true,novelChapters:true,characters:true}},
            pages:{where:{composedImageUrl:{not:null}},orderBy:{pageNumber:"asc"},take:1,select:{composedImageUrl:true}},
            characters:{where:{avatarUrl:{not:null}},take:1,select:{avatarUrl:true}},
            comicChapters:{where:{publishedChapterId:{not:null}},take:1,select:{id:true}},
          },
        }),
        prisma.studioProject.groupBy({by:["workType"],where:base,_count:{_all:true}}),
        searchParams.get("capabilities")==="1" ? getImageGenCapabilities() : undefined,
      ]);
      const counts=Object.fromEntries(groups.map(g=>[g.workType,g._count._all]));
      counts.all=groups.reduce((sum,g)=>sum+g._count._all,0);
      const totalItems=counts[type || "all"] ?? 0;
      const projects=items.map(({pages,characters,comicChapters,...item})=>({
        ...item,coverUrl:item.coverUrl || pages[0]?.composedImageUrl || characters[0]?.avatarUrl || null,
        rendered:pages.length>0,linked:Boolean(item.publishedStoryId || comicChapters.length),
      }));
      return NextResponse.json({success:true,projects,counts,capabilities,
        pagination:{page,pageSize,totalItems,totalPages:Math.ceil(totalItems/pageSize)}});
    }

    const [projects, capabilities] = await Promise.all([
      prisma.studioProject.findMany({
        where: {
          userId,
          ...(workTypeFilter && workTypeFilter !== "all" ? { workType: workTypeFilter } : {}),
        },
        orderBy: { updatedAt: "desc" },
        include: {
          sourceStory: { select: { id: true, title: true, coverImage: true, category: true } },
          characters: { orderBy: { createdAt: "desc" } },
          comicChapters: { orderBy: [{ chapterNumber: "asc" }, { createdAt: "asc" }] },
          pages: { orderBy: { pageNumber: "asc" } },
          novelChapters: { orderBy: { chapterNumber: "asc" } },
        },
      }),
      getImageGenCapabilities(),
    ]);

    return NextResponse.json({
      success: true,
      projects,
      capabilities,
    });
  } catch (err) {
    console.error("[API Studio Projects GET] Error:", err);
    return NextResponse.json(
      { success: false, message: "Không thể tải danh sách bộ truyện sáng tạo." },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    if (!session?.user) {
      return NextResponse.json(
        { success: false, message: "Vui lòng đăng nhập để tạo bộ truyện mới." },
        { status: 401 }
      );
    }

    const userId = (session.user as { id?: string }).id;
    if (!userId) {
      return NextResponse.json({ success: false, message: "Phiên đăng nhập không hợp lệ." }, { status: 401 });
    }

    const parsed = CreateProjectSchema.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      return NextResponse.json(
        { success: false, message: parsed.error.issues[0]?.message || "Dữ liệu không hợp lệ." },
        { status: 400 }
      );
    }

    const { title, description, workType, sourceType, artStyle, sourceStoryId, isPublic } = parsed.data;
    let validStoryId: string | null = null;
    if (sourceStoryId) {
      const exists = await prisma.story.findUnique({
        where: { id: sourceStoryId },
        select: { id: true },
      });
      if (exists) validStoryId = exists.id;
    }

    const resolvedWorkType = workType || (validStoryId ? "COMIC_ADAPTATION" : "COMIC_ORIGINAL");
    const resolvedSourceType = sourceType || (validStoryId ? "NOVEL" : "PROMPT");

    const project = await prisma.studioProject.create({
      data: {
        userId,
        title,
        description: description || null,
        workType: resolvedWorkType,
        sourceType: resolvedSourceType,
        artStyle,
        sourceStoryId: validStoryId,
        isPublic,
      },
      include: {
        sourceStory: { select: { id: true, title: true, coverImage: true, category: true } },
        characters: true,
        comicChapters: true,
        pages: true,
        novelChapters: true,
      },
    });

    return NextResponse.json({ success: true, project }, { status: 201 });
  } catch (err) {
    console.error("[API Studio Projects POST] Error:", err);
    return NextResponse.json(
      { success: false, message: "Không thể tạo bộ truyện tranh mới." },
      { status: 500 }
    );
  }
}
