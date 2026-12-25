import {PrismaClient} from '@prisma/client'
import assert from 'node:assert/strict'
const db = new PrismaClient()
try {
  const [row] = await db.$queryRaw`SELECT DB_NAME() AS db`
  assert.equal(row.db,'LuminaNovel')
  const projects = await db.studioProject.findMany({select:{
    publishedStoryId:true,workType:true,comicChapters:{select:{publishedChapterId:true}}
  }})
  const storyIds=projects.flatMap(p=>p.publishedStoryId?[p.publishedStoryId]:[])
  const links=projects.flatMap(p=>p.comicChapters.flatMap(c=>c.publishedChapterId?[c.publishedChapterId]:[]))
  const stories=await db.story.findMany({where:{id:{in:storyIds}},select:{id:true}})
  const chapters=await db.chapter.findMany({where:{OR:[{storyId:{in:storyIds}},{id:{in:links}}]},select:{id:true,storyId:true}})
  const ambiguous=projects.filter(p=>{
    const sid=p.publishedStoryId
    const ids=p.comicChapters.map(c=>c.publishedChapterId).filter(Boolean)
    if(sid && (!stories.some(s=>s.id===sid)||storyIds.filter(i=>i===sid).length!==1)) return true
    if(ids.some(id=>links.filter(i=>i===id).length!==1||!chapters.some(c=>c.id===id&&c.storyId===sid))) return true
    const stored=chapters.filter(c=>c.storyId===sid)
    return p.workType!=='NOVEL_ORIGINAL' && (p.comicChapters.length ? stored.length!==ids.length : stored.length>1)
  })
  console.log({projects:projects.length,storyLinks:storyIds.length,chapterLinks:links.length,
    duplicateStories:storyIds.length-new Set(storyIds).size,duplicateChapters:links.length-new Set(links).size,
    ambiguousProjects:ambiguous.length})
} finally { await db.$disconnect() }
