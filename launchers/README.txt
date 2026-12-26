LUMINA STUDIO - HUONG DAN KHOI DONG & TAT HE THONG
==================================================

1) CAC FILE O THU MUC GOC:
   - status_production.bat        : Mở bảng thông số và 4 ô log, không khởi động lại dịch vụ.
   - logs_production.bat          : Mở rộng phần log. Nhấn M để hiện bảng dịch vụ.
   - start_production.bat tự mở bảng giám sát. Đóng bảng không tắt dịch vụ.
     P dừng hoặc tiếp tục log, ↑ ↓ cuộn, 1–4 phóng to một ô, 0 thu lại, Q đóng bảng.
     G chuyển giữa log ứng dụng và Ollama, GPU Relay, sự kiện GPU, Supervisor.
     Dấu ! chỉ luồng stderr. Giờ trên ô là lần ghi tệp gần nhất đã đọc, có thể từ phiên cũ.
     Giữ tối đa 160 dòng mỗi ô, đọc tối đa 32 KiB cuối mỗi lần. Log đầy đủ nằm trong backups\service.
     Bảng WPF dự phòng chạy bằng powershell.exe -NoProfile -ExecutionPolicy RemoteSigned -File scripts\windows\lumina_open_split.ps1 -Classic
   - start_production.bat          : Bat tron goi ca he thong (SQL check + Ollama + AI :8001 + Comic :8002 + Web :3000)
   - stop_production.bat           : Tat sach tat ca dich vu va tra GPU RTX 4060 + RAM ve 0%
   - setup_cloudflare_tunnel.bat   : Mo duong ham Online https://luminatruyen.click (khi can chia se internet)

2) KHI MUON BAT / DEBUG TUNG LOP RIENG LE (trong thu muc launchers/):
   - 01_layer1_database_check.bat     : Kiem tra SQL Server :1433 & don cache
   - 02_layer2_ollama_model.bat       : Bat rieng Ollama Local AI (:11434 - lumina-story:4b)
   - 03_layer3_ai_service.bat         : Bat rieng Python AI Service (:8001 - Manga OCR + TTS)
   - 04_layer4_web_app.bat            : Bat rieng Next.js Production (:3000)
   - 05_layer5_ai_gateway_optional.bat: Bat AI Gateway tuy chon (:8000)
   - 06_layer6_comic_renderer.bat     : Bat rieng dong co ve tranh Animagine XL 4.0 (:8002)
   - 00_start_all_layers.bat          : Loi tat goi thang ..\start_production.bat
   - 99_stop_all_layers.bat           : Loi tat goi thang ..\stop_production.bat
