import { foldVietnameseText } from "@/lib/vietnamese-search";

export type GuideRole = "guest" | "reader" | "author" | "admin";

export interface GuideArticle {
  slug: string;
  title: string;
  group: string;
  roles: GuideRole[];
  keywords: string[];
  featureId: string;
  goal: string;
  prerequisites: string[];
  steps: string[];
  expected: string;
  recovery: string[];
  backAction: string;
  screenshot: string;
  screenshotAlt: string;
  actionHref: string;
  actionLabel: string;
  reviewedBuild: string;
}

export const ALLOWED_GUIDE_ROUTE_PREFIXES = [
  "/",
  "/guide",
  "/create",
  "/studio",
  "/my-works",
  "/translate",
  "/search",
  "/library",
  "/ranking",
  "/showcase",
  "/login",
  "/settings",
] as const;

export function isAllowedGuideRoute(href: string): boolean {
  if (!href || typeof href !== "string") return false;
  const trimmed = href.trim();
  if (!trimmed.startsWith("/") || trimmed.startsWith("//")) return false;
  if (trimmed.startsWith("/api/")) return false;
  const pathname = trimmed.split("?")[0].split("#")[0];
  return ALLOWED_GUIDE_ROUTE_PREFIXES.some(
    (prefix) => pathname === prefix || (prefix !== "/" && pathname.startsWith(`${prefix}/`))
  );
}

const ROLE_WEIGHT: Record<GuideRole, number> = {
  guest: 0,
  reader: 1,
  author: 2,
  admin: 3,
};

export function canRoleAccessGuideArticle(role: GuideRole, article: GuideArticle): boolean {
  if (article.roles.includes(role)) return true;
  if (role === "admin") return true;
  if (role === "author" && article.roles.includes("reader")) return true;
  if (ROLE_WEIGHT[role] >= 1 && article.roles.includes("guest")) return true;
  return false;
}

export const GUIDE_GROUPS = [
  "Bắt đầu",
  "Đọc, dịch và nghe",
  "Tiểu thuyết",
  "Nhân vật",
  "Truyện tranh",
  "Quản lý Chap",
  "Canvas",
  "Dùng AI",
  "Xuất bản",
  "Khắc phục sự cố",
] as const;

export const GUIDE_ARTICLES: GuideArticle[] = [
  {
    slug: "bat-dau",
    title: "Bắt đầu nhanh: Chọn mục tiêu, tạo và tìm lại dự án",
    group: "Bắt đầu",
    roles: ["guest", "reader", "author", "admin"],
    keywords: ["bat dau", "dang nhap", "du an", "kho cua toi", "vai tro", "tao moi"],
    featureId: "onboarding-start",
    goal: "Giúp người mới hiểu 3 phân khu chính của Lumina (Khám phá, Xưởng Sáng Tạo, Kho của tôi) và tạo dự án đầu tiên.",
    prerequisites: [
      "Đã mở trang chủ LuminaNovel.",
      "Đăng nhập tài khoản để tạo dự án và lưu bản nháp vào SQL Server.",
    ],
    steps: [
      "Trên thanh điều hướng trên cùng, chọn \"Sáng tạo\" để mở Xưởng Sáng Tạo (/create).",
      "Nếu chưa đăng nhập, bấm \"Đăng nhập\" để vào đúng phiên tác giả của bạn.",
      "Tại mục chọn bộ truyện, bấm \"+ Tạo truyện mới\", đặt tên dự án và lưu nháp.",
      "Bất cứ lúc nào muốn mở lại dự án cũ, chọn \"Kho của tôi\" (/my-works) để tìm đúng bộ truyện và Chap.",
    ],
    expected: "Dự án mới xuất hiện trong danh sách chọn bộ truyện và nằm gọn trong Kho của tôi ở trạng thái riêng tư.",
    recovery: [
      "Nếu hệ thống báo chưa đăng nhập hoặc sai vai trò: bấm Đăng nhập lại bằng tài khoản có quyền tác giả; bản nháp cục bộ trong trình duyệt vẫn được giữ.",
      "Nếu không thấy dự án vừa tạo: kiểm tra lại tài khoản đang đăng nhập và tải lại danh sách tại Kho của tôi.",
    ],
    backAction: "Quay lại danh mục Lumina Guide hoặc mở Kho của tôi.",
    screenshot: "/guide/v40/bat-dau.svg",
    screenshotAlt: "Sơ đồ 3 phân khu chính của LuminaNovel: Khám phá, Sáng tạo và Kho của tôi",
    actionHref: "/create",
    actionLabel: "Mở Xưởng Sáng Tạo",
    reviewedBuild: "v40-g10",
  },
  {
    slug: "doc-dich-nghe",
    title: "Đọc, dịch đa ngôn ngữ và nghe truyện có đồng bộ",
    group: "Đọc, dịch và nghe",
    roles: ["guest", "reader", "author", "admin"],
    keywords: ["doc", "dich", "nghe", "audio", "tts", "ngon ngu", "ban goc", "ocr", "manga"],
    featureId: "reader-translate-audio",
    goal: "Chuyển ngôn ngữ đọc/dịch mượt mà, đối chiếu bản gốc khi cần và nghe truyện theo từng đoạn.",
    prerequisites: ["Mở một chương truyện chữ hoặc truyện tranh bất kỳ từ Khám phá hoặc Tìm kiếm."],
    steps: [
      "Ở thanh công cụ đọc chương, chọn ngôn ngữ muốn dịch (ví dụ Tiếng Việt) hoặc bấm chuyển về \"Bản gốc\".",
      "Với truyện tranh có chữ nước ngoài, bật chế độ dịch trang để hệ thống quét OCR và giữ nguyên các trang lỗi về bản gốc.",
      "Bấm biểu tượng Loa (Nghe truyện) để phát âm thanh từng đoạn và tự đánh dấu vị trí đang đọc.",
      "Bấm \"Lưu\" (Bookmark) để khi quay lại hệ thống mở đúng chương và đoạn bạn đang đọc dở.",
    ],
    expected: "Nội dung hiển thị đúng ngôn ngữ đã chọn, luôn chuyển về bản gốc được ngay lập tức, và tiến độ đọc được lưu.",
    recovery: [
      "Nếu OCR thiếu chữ hoặc dịch chậm: giữ chế độ xem \"Bản gốc\" và bấm \"Dịch lại trang\" cho riêng trang bị thiếu.",
      "Nếu âm thanh chưa sẵn sàng hoặc dịch vụ AI đang tắt: bạn vẫn đọc toàn bộ văn bản bình thường và thử phát lại sau khi dịch vụ bật.",
    ],
    backAction: "Quay lại danh sách chương hoặc trang tìm kiếm truyện.",
    screenshot: "/guide/v40/doc-dich-nghe.svg",
    screenshotAlt: "Minh họa thanh công cụ trình đọc: chọn ngôn ngữ dịch, đối chiếu bản gốc và phát âm thanh",
    actionHref: "/search",
    actionLabel: "Tìm truyện để đọc thử",
    reviewedBuild: "v40-g10",
  },
  {
    slug: "tieu-thuyet",
    title: "Viết tiểu thuyết cùng AI: Lập dàn ý, chỉnh sửa và viết tiếp",
    group: "Tiểu thuyết",
    roles: ["author", "admin"],
    keywords: ["tieu thuyet", "viet truyen", "dan y", "viet tiep", "chuong", "lap doan"],
    featureId: "novel-writer",
    goal: "Tạo dàn ý chương rõ mạch truyện, chỉnh tay từng đoạn và yêu cầu AI viết tiếp mà không lệch nhân vật.",
    prerequisites: ["Đã đăng nhập tài khoản tác giả và mở Xưởng Sáng Tạo."],
    steps: [
      "Mở tab \"Viết Tiểu Thuyết\" (/create?tab=novel-writer) và chọn bộ truyện đang làm.",
      "Nhập tóm tắt bối cảnh, nhân vật chính và mục tiêu chương rồi bấm tạo dàn ý.",
      "Kiểm tra dàn ý, chỉnh sửa trực tiếp các chi tiết quan trọng (tên riêng, vật phẩm, xưng hô).",
      "Bấm \"Viết tiếp\" để sinh đoạn kế tiếp và bấm \"Lưu nháp\" trước khi chuyển chương.",
    ],
    expected: "Chương văn bản được lưu đúng thứ tự trong bộ truyện, giữ nhất quán xưng hô và tình tiết đã khóa.",
    recovery: [
      "Nếu AI lặp đoạn hoặc quên chi tiết: ghi ngắn 2–3 gạch đầu dòng tóm tắt đoạn trước vào ô ngữ cảnh trước khi bấm Viết tiếp.",
      "Nếu mạng hoặc AI cục bộ bận: nội dung đang soạn vẫn nằm trong bản nháp trình duyệt, không bị mất chữ.",
    ],
    backAction: "Quay lại tab Sáng tác hoặc Kho của tôi.",
    screenshot: "/guide/v40/tieu-thuyet.svg",
    screenshotAlt: "Minh họa giao diện Viết Tiểu Thuyết với dàn ý chương, vùng soạn thảo và nút Viết tiếp",
    actionHref: "/create?tab=novel-writer",
    actionLabel: "Mở Xưởng Viết Tiểu Thuyết",
    reviewedBuild: "v40-g10",
  },
  {
    slug: "nhan-vat",
    title: "Đúc & khóa nhân vật bằng ảnh tham chiếu nhất quán",
    group: "Nhân vật",
    roles: ["author", "admin"],
    keywords: ["nhan vat", "khoa mat", "anh tham chieu", "character", "trang phuc", "ip-adapter"],
    featureId: "character-forge",
    goal: "Tạo và khóa hồ sơ nhân vật (khuôn mặt, kiểu tóc, trang phục) để giữ đồng nhất xuyên suốt nhiều trang.",
    prerequisites: ["Đã chọn hoặc tạo một dự án trong Xưởng Sáng Tạo."],
    steps: [
      "Mở tab \"Đúc & Khóa NV\" (/create?tab=characters) hoặc bấm nút \"Đúc & Khóa NV\" trên thanh dự án.",
      "Nhập tên nhân vật, mô tả rõ ngoại hình đặc trưng (màu tóc, áo khoác, đạo cụ nhận diện).",
      "Tạo ảnh mẫu hoặc tải ảnh tham chiếu sạch (rõ mặt, không che khuất) rồi bấm \"Khóa nhân vật\".",
      "Quay lại tab vẽ truyện tranh và tích chọn đúng nhân vật đã khóa trước khi tạo trang.",
    ],
    expected: "Nhân vật xuất hiện trên thanh Nhân vật khóa của dự án và được tự động gắn vào prompt/IP-Adapter khi vẽ.",
    recovery: [
      "Nếu AI nhầm người hoặc sai trang phục: giảm số nhân vật xuất hiện trong cùng 1 khung xuống 1–2 người và kiểm tra lại ảnh tham chiếu chính diện.",
      "Nếu ảnh khóa bị mờ: thay bằng ảnh chân dung rõ mặt, đủ sáng và thử vẽ lại riêng khung đó.",
    ],
    backAction: "Quay lại Xưởng Sáng Tạo để bắt đầu vẽ trang.",
    screenshot: "/guide/v40/nhan-vat.svg",
    screenshotAlt: "Minh họa thẻ khóa nhân vật gồm tên, mô tả trang phục và ảnh tham chiếu chuẩn",
    actionHref: "/create?tab=characters",
    actionLabel: "Mở Đúc & Khóa Nhân Vật",
    reviewedBuild: "v40-g10",
  },
  {
    slug: "truyen-tranh",
    title: "Tạo truyện tranh: So sánh 3 phong cách và xem trước 15 trang",
    group: "Truyện tranh",
    roles: ["author", "admin"],
    keywords: ["truyen tranh", "webtoon", "manga", "comic", "khung", "panel", "15 trang", "trang ghep"],
    featureId: "comic-production",
    goal: "Chọn đúng 1 trong 3 phong cách (Webtoon, Manga, Comic), phân biệt rõ 1 ảnh lẻ với 1 trang ghép nhiều khung và xem trước dự toán.",
    prerequisites: ["Đã mở Xưởng Sáng Tạo tab \"1 Câu Prompt → Truyện\" hoặc \"Chuyển Tiểu Thuyết\"."],
    steps: [
      "Ở chế độ Cơ bản, đi lần lượt 4 bước: Ý tưởng → Nhân vật → Kiểu truyện & Độ dài → Xem trước & Tạo.",
      "Chọn 1 trong 3 phong cách hiển thị: Webtoon (cuộn dọc thoáng), Manga (nhiều khung nhịp nhanh) hoặc Comic (khung lưới đều).",
      "Xem trước bảng dự toán: số trang, tổng số khung (1 trang ghép chứa nhiều khung/panel) và thời gian ước tính trên RTX 4060.",
      "Bấm \"Lập Beat Sheet\" để duyệt dàn ý phân cảnh rồi mới bấm tạo để tránh lãng phí thời gian GPU.",
    ],
    expected: "Hệ thống hiển thị đúng số trang, số khung và bố cục ghép trang tương ứng với phong cách đã chọn.",
    recovery: [
      "Nếu nhầm 1 ảnh lẻ với 1 trang ghép: mỗi trang trong Lumina là 1 trang hoàn chỉnh được ghép từ 1–8 khung (panel) kèm bóng thoại; xem mục \"Tổng khung\" trên thẻ Xem trước.",
      "Nếu muốn vẽ nhanh để duyệt trước: chọn chất lượng Nháp (Draft), sau đó nâng nét riêng các trang ưng ý.",
    ],
    backAction: "Quay lại chế độ Cơ bản hoặc mở danh sách Chap.",
    screenshot: "/guide/v40/truyen-tranh.svg",
    screenshotAlt: "So sánh 3 phong cách Webtoon, Manga, Comic và cấu trúc 1 trang ghép nhiều khung",
    actionHref: "/create?tab=prompt-comic",
    actionLabel: "Mở Xưởng Vẽ Truyện Tranh",
    reviewedBuild: "v40-g10",
  },
  {
    slug: "quan-ly-chap",
    title: "Quản lý Chap: Nối thêm 5 trang, tạm dừng và tiếp tục an toàn",
    group: "Quản lý Chap",
    roles: ["author", "admin"],
    keywords: ["quan ly chap", "chap", "chuong", "noi trang", "ve tiep", "tam dung", "tiep tuc", "checkpoint"],
    featureId: "chapter-queue",
    goal: "Nối thêm trang vào đúng Chap đang có (+1/+3/+5 trang), tạm dừng giữa chừng và tiếp tục từ checkpoint mà không vẽ lại trang cũ.",
    prerequisites: ["Đã có ít nhất 1 Chap trong dự án với các trang đã vẽ trước đó."],
    steps: [
      "Chọn đúng Chap đích ở thanh \"Chap đang sáng tác\" (không bấm \"+ Tạo Chap mới\" nếu bạn muốn nối tiếp).",
      "Chuyển sang chế độ \"Sản xuất Chap\", chọn hành động \"Viết tiếp\" và nhập số trang muốn nối thêm (ví dụ +5 trang).",
      "Theo dõi thanh hàng đợi nền: mỗi trang vẽ xong được lưu checkpoint ngay vào SQL Server.",
      "Nếu cần nghỉ máy, bấm \"Tạm dừng\"; khi quay lại bấm \"Tiếp tục tác vụ\" để vẽ nốt đúng các trang còn thiếu.",
    ],
    expected: "Các trang mới được đánh số nối tiếp nguyên tử (ví dụ 16→20), toàn bộ ID và ảnh các trang trước giữ nguyên 100%.",
    recovery: [
      "Nếu lỡ nhầm \"Nối Chap\" với \"Tạo Chap mới\": mở \"Quản lý Chap\" để kiểm tra lại Chap đích trước khi bấm tạo; nút tạo luôn hiển thị rõ nơi lưu.",
      "Nếu trình duyệt bị đóng hoặc tác vụ đứng quá 90 giây: hệ thống tự chuyển trạng thái Tạm dừng để bạn bấm Tiếp tục tác vụ an toàn.",
    ],
    backAction: "Quay lại Xưởng Sáng Tạo hoặc mở Kho của tôi.",
    screenshot: "/guide/v40/quan-ly-chap.svg",
    screenshotAlt: "Minh họa thanh hàng đợi Chap: nối thêm trang, tạm dừng và tiếp tục từ checkpoint",
    actionHref: "/my-works",
    actionLabel: "Mở Kho của tôi để quản lý Chap",
    reviewedBuild: "v40-g10",
  },
  {
    slug: "canvas",
    title: "Biên tập Canvas: Sửa bóng thoại, hoàn tác và lưu phiên bản",
    group: "Canvas",
    roles: ["author", "admin"],
    keywords: ["canvas", "sua thoai", "bong thoai", "hoan tac", "undo", "tran chu", "bien tap"],
    featureId: "canvas-editor",
    goal: "Chỉnh sửa nội dung, vị trí, cỡ chữ bóng thoại trực tiếp trên trang truyện và hoàn tác an toàn khi cần.",
    prerequisites: ["Đã có ít nhất một trang truyện tranh đã vẽ trong dự án."],
    steps: [
      "Từ thanh trên cùng của Xưởng Sáng Tạo hoặc Kho của tôi, bấm \"Biên tập\" (/studio) để mở Phòng Biên Tập Canvas.",
      "Chọn trang cần sửa, bấm trực tiếp vào bóng thoại để chỉnh chữ, kéo vị trí hoặc đổi kích thước chữ.",
      "Nếu thao tác nhầm, bấm \"Hoàn tác\" (Undo) để quay lại trạng thái trước đó.",
      "Bấm \"Lưu\" để cập nhật trang ghép và kiểm tra xem trước trên máy tính lẫn điện thoại.",
    ],
    expected: "Bóng thoại hiển thị sắc nét, không che mặt nhân vật, chữ nằm gọn trong khung và khớp bản lưu.",
    recovery: [
      "Nếu chữ bị tràn khỏi bóng thoại: rút gọn câu thoại hoặc giảm cỡ chữ 1–2 nấc rồi kéo rộng khung thoại.",
      "Nếu mở ảnh đơn cũ thiếu lớp bóng thoại tách rời: dùng công cụ thêm bóng thoại mới hoặc vẽ lại riêng khung đó.",
    ],
    backAction: "Quay lại danh sách trang của Chap.",
    screenshot: "/guide/v40/canvas.svg",
    screenshotAlt: "Minh họa Phòng Biên Tập Canvas với khung chỉnh bóng thoại, nút Hoàn tác và Lưu",
    actionHref: "/studio",
    actionLabel: "Mở Phòng Biên Tập Canvas",
    reviewedBuild: "v40-g10",
  },
  {
    slug: "dung-ai",
    title: "Viết yêu cầu (Prompt) cho AI rõ cảnh, người và hành động",
    group: "Dùng AI",
    roles: ["guest", "reader", "author", "admin"],
    keywords: ["dung ai", "prompt", "mo ta", "canh", "hanh dong", "chi tiet", "seed", "nang cao"],
    featureId: "ai-prompting",
    goal: "Viết mô tả ngắn gọn, rõ cấu trúc (Bối cảnh + Nhân vật + 1 Hành động chính + Lời thoại) để AI vẽ đúng ý nhất.",
    prerequisites: ["Đang ở ô nhập ý tưởng trong Xưởng Sáng Tạo."],
    steps: [
      "Mỗi khung chỉ mô tả 1 hành động chính và tối đa 2 nhân vật để tránh rối bố cục.",
      "Nêu rõ bối cảnh ánh sáng/thời tiết (ví dụ: sân ga đêm mưa, ánh đèn vàng) để giữ liền mạch cả Chap.",
      "Đặt lời thoại ngắn gọn trong ngoặc kép ngay sau tên nhân vật đang nói.",
      "Khi cần giữ nguyên bố cục để thử chỉnh nhẹ chi tiết, bật chế độ \"Nâng cao\" và giữ cố định cùng một mã Seed.",
    ],
    expected: "Kịch bản Beat Sheet tách cảnh chính xác, giảm hẳn lỗi bỏ sót đạo cụ hoặc thêm chi tiết thừa.",
    recovery: [
      "Nếu AI bỏ sót chi tiết bắt buộc hoặc thêm sai vật thể: sửa trực tiếp dòng cảnh trong Beat Sheet trước khi bấm vẽ.",
      "Nếu muốn bỏ toàn bộ tinh chỉnh kỹ thuật: dùng nút \"Đặt lại phần Nâng cao\" mà không làm mất đoạn ý tưởng đã nhập.",
    ],
    backAction: "Quay lại ô nhập ý tưởng trong Xưởng Sáng Tạo.",
    screenshot: "/guide/v40/dung-ai.svg",
    screenshotAlt: "Công thức viết prompt 4 phần: Bối cảnh, Nhân vật, Hành động chính và Lời thoại ngắn",
    actionHref: "/create?tab=prompt-comic",
    actionLabel: "Thử viết prompt tại Xưởng Sáng Tạo",
    reviewedBuild: "v40-g10",
  },
  {
    slug: "xuat-ban",
    title: "Xuất bản tác phẩm: Duyệt bản nháp và kiểm tra bản công khai",
    group: "Xuất bản",
    roles: ["author", "admin"],
    keywords: ["xuat ban", "dang truyen", "cong khai", "duyet nhap", "sua sau dang", "thieu trang"],
    featureId: "publish-workflow",
    goal: "Kiểm tra đủ trang, đúng thứ tự rồi xuất bản từ bản nháp riêng tư ra Danh mục chính an toàn.",
    prerequisites: ["Đã đăng nhập tác giả và có ít nhất 1 Chap đã hoàn thiện trang."],
    steps: [
      "Mở \"Kho của tôi\" (/my-works) và chọn bộ truyện cần xuất bản.",
      "Mở trình đọc thử để kiểm tra đủ số trang, đúng thứ tự khung và không có trang trống.",
      "Bấm \"Xuất bản\" và xác nhận phạm vi các Chap sẽ công khai (hệ thống tự chặn nếu Chap rỗng).",
      "Sau khi xuất bản, bấm mở liên kết trang truyện công khai để đối chiếu hiển thị với bản duyệt.",
    ],
    expected: "Tác phẩm hiển thị trên Danh mục chính với đầy đủ số trang và thứ tự khớp bản nháp đã duyệt.",
    recovery: [
      "Nếu hệ thống báo thiếu trang hoặc Chap rỗng: quay lại hoàn thiện ít nhất 1 trang trước khi xuất bản.",
      "Nếu muốn sửa sau khi đăng: chỉnh sửa trên bản nháp/Canvas rồi lưu cập nhật; phiên bản cũ vẫn được bảo vệ khi có lỗi.",
    ],
    backAction: "Quay lại Kho của tôi để quản lý trạng thái hiển thị.",
    screenshot: "/guide/v40/xuat-ban.svg",
    screenshotAlt: "Quy trình xuất bản an toàn: Kiểm tra bản nháp, chặn Chap rỗng và đối chiếu bản công khai",
    actionHref: "/my-works",
    actionLabel: "Mở Kho của tôi để kiểm tra xuất bản",
    reviewedBuild: "v40-g10",
  },
  {
    slug: "khac-phuc-su-co",
    title: "Khắc phục sự cố: Hàng đợi GPU bận, dịch vụ tắt và hết dung lượng",
    group: "Khắc phục sự cố",
    roles: ["guest", "reader", "author", "admin"],
    keywords: ["su co", "loi", "gpu ban", "dich vu tat", "het dung luong", "oom", "hang doi", "khoi phuc"],
    featureId: "troubleshooting",
    goal: "Nhận biết nhanh nguyên nhân khi GPU đang bận, dịch vụ AI tạm tắt hoặc bộ nhớ đầy và cách khôi phục không mất dữ liệu.",
    prerequisites: ["Gặp thông báo chờ hàng đợi hoặc dịch vụ tạm ngưng trên giao diện."],
    steps: [
      "Kiểm tra thanh trạng thái hệ thống hoặc hàng đợi Chap ở đầu Xưởng Sáng Tạo.",
      "Nếu GPU RTX 4060 đang bận xử lý 1 tác vụ khác, chờ tác vụ hiện tại xong (hệ thống chỉ chạy 1 tác vụ GPU/lần để tránh tràn 8GB VRAM).",
      "Nếu dịch vụ AI (:8001) hoặc Renderer (:8002) đang tắt, khởi chạy lại qua trình quản lý hệ thống rồi bấm \"Tiếp tục tác vụ\".",
      "Nếu máy báo sắp hết dung lượng ổ đĩa, dọn tệp xuất tạm và thử lưu lại — bản nháp đã lưu trước đó không bị ghi đè.",
    ],
    expected: "Tác vụ tự nối lại từ đúng trang checkpoint gần nhất mà không làm hỏng dữ liệu đã có.",
    recovery: [
      "Khi AI tắt hoàn toàn: bạn vẫn đọc truyện, xem Kho của tôi, chỉnh sửa nháp chữ và mở toàn bộ Lumina Guide bình thường.",
      "Khi GPU nóng trên 82°C: hệ thống tự nghỉ ngắn để hạ nhiệt rồi chạy tiếp, không cần tắt trình duyệt.",
    ],
    backAction: "Quay lại trang bạn đang thao tác trước khi gặp lỗi.",
    screenshot: "/guide/v40/khac-phuc-su-co.svg",
    screenshotAlt: "Sơ đồ kiểm tra trạng thái 4 dịch vụ cục bộ, hàng đợi GPU đơn luồng và khôi phục checkpoint",
    actionHref: "/guide",
    actionLabel: "Xem toàn bộ danh mục hướng dẫn",
    reviewedBuild: "v40-g10",
  },
];

const GUIDE_SYNONYM_GROUPS: string[][] = [
  ["chap", "chuong", "chapter"],
  ["khung", "panel", "o tranh"],
  ["ve tiep", "noi trang", "noi chap", "append", "viet tiep"],
  ["dich", "translate", "ngon ngu", "ban goc"],
  ["nghe", "audio", "tts", "giong doc", "loa"],
  ["nhan vat", "character", "khoa mat", "anh tham chieu"],
  ["canvas", "sua thoai", "bong thoai", "bien tap"],
  ["xuat ban", "dang truyen", "cong khai", "publish"],
  ["loi", "su co", "gpu", "vram", "cham", "treo", "khoi phuc"],
];

export function expandGuideQueryTerms(rawQuery: string): string[] {
  const folded = foldVietnameseText(rawQuery);
  if (!folded) return [];
  const terms = new Set<string>([folded]);
  const tokens = folded.split(" ").filter((t) => t.length >= 2);
  for (const tk of tokens) terms.add(tk);

  for (const group of GUIDE_SYNONYM_GROUPS) {
    const matched = group.some((syn) => folded.includes(syn) || tokens.includes(syn));
    if (matched) {
      for (const syn of group) terms.add(syn);
    }
  }
  return Array.from(terms);
}

export function getGuideArticleBySlug(slug: string): GuideArticle | undefined {
  return GUIDE_ARTICLES.find((a) => a.slug === slug);
}

const VI_GUIDE_STOPWORDS = new Set([
  "la", "va", "cua", "cho", "voi", "khi", "thi", "co", "khong", "nay", "do", "cac", "mot", "tu", "tai", "ve", "de", "lam", "sao", "nhu", "the", "nao",
]);

export function searchGuideArticles(
  rawQuery: string,
  groupFilter?: string | null
): {
  matches: GuideArticle[];
  suggestions: GuideArticle[];
  expandedTerms: string[];
} {
  const pool =
    groupFilter && groupFilter !== "all"
      ? GUIDE_ARTICLES.filter((a) => a.group === groupFilter)
      : GUIDE_ARTICLES;

  const folded = foldVietnameseText(rawQuery);
  if (!folded) {
    return { matches: pool, suggestions: [], expandedTerms: [] };
  }

  const rawTokens = folded.split(" ").filter((t) => t.length >= 2);
  const meaningfulTokens = rawTokens.filter((t) => !VI_GUIDE_STOPWORDS.has(t));
  const checkTokens = meaningfulTokens.length > 0 ? meaningfulTokens : rawTokens;
  const expandedTerms = expandGuideQueryTerms(rawQuery);
  const synonymPhrases = expandedTerms.filter((t) => !rawTokens.includes(t) && t !== folded);

  const scored = pool
    .map((article) => {
      const hayTitle = foldVietnameseText(article.title);
      const hayGroup = foldVietnameseText(article.group);
      const hayKeywords = foldVietnameseText(article.keywords.join(" "));
      const hayBody = foldVietnameseText(
        `${article.goal} ${article.steps.join(" ")} ${article.recovery.join(" ")}`
      );
      const combined = `${hayTitle} ${hayGroup} ${hayKeywords} ${hayBody}`;

      let score = 0;
      const directFullMatch =
        hayTitle.includes(folded) ||
        hayGroup.includes(folded) ||
        hayKeywords.includes(folded) ||
        hayBody.includes(folded);

      if (hayTitle.includes(folded)) score += 120;
      if (hayGroup.includes(folded)) score += 90;
      if (hayKeywords.includes(folded)) score += 80;
      if (hayBody.includes(folded)) score += 40;

      let matchedTokenCount = 0;
      for (const tk of checkTokens) {
        if (combined.includes(tk)) {
          matchedTokenCount += 1;
          if (hayTitle.includes(tk)) score += 30;
          else if (hayKeywords.includes(tk)) score += 25;
          else if (hayGroup.includes(tk)) score += 20;
          else score += 8;
        }
      }

      let matchedSynonym = false;
      for (const syn of synonymPhrases) {
        if (hayTitle.includes(syn)) {
          score += 50;
          matchedSynonym = true;
        } else if (hayKeywords.includes(syn)) {
          score += 40;
          matchedSynonym = true;
        } else if (hayGroup.includes(syn)) {
          score += 30;
          matchedSynonym = true;
        } else if (hayBody.includes(syn)) {
          score += 15;
          matchedSynonym = true;
        }
      }

      const requiredMatches = checkTokens.length <= 2 ? checkTokens.length : Math.ceil(checkTokens.length * 0.65);
      const passesThreshold =
        directFullMatch ||
        matchedTokenCount >= requiredMatches ||
        (matchedSynonym && checkTokens.length <= 3);

      return { article, score: passesThreshold ? score : 0 };
    })
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score);

  if (scored.length > 0) {
    return {
      matches: scored.map((s) => s.article),
      suggestions: [],
      expandedTerms,
    };
  }

  // Fallback: suggest 4 nearest foundational topics when no exact match
  const fallbackSlugs = ["bat-dau", "truyen-tranh", "quan-ly-chap", "khac-phuc-su-co"];
  const suggestions = fallbackSlugs
    .map((slug) => getGuideArticleBySlug(slug))
    .filter((a): a is GuideArticle => Boolean(a));

  return {
    matches: [],
    suggestions,
    expandedTerms,
  };
}
