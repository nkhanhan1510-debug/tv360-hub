# TV360 Sports Content Hub

React 18 + TypeScript + Vite + Tailwind + Zustand + React Router 7. Backend: Supabase (fallback IndexedDB local mode qua `src/data/adapter.ts`). Test: Vitest + RTL.

Lệnh: `npm run typecheck`, `npm test`, `npm run build`.

## Quy tắc làm việc (bắt buộc, áp dụng cho cả subagent)

- **Main agent = điều phối**: chỉ phân rã việc, giao subagent, tổng hợp. Không tự triển khai hàng loạt.
- **Chọn model khi gọi subagent**:
  - `sonnet` — thực thi: viết code, test, sửa build, migration, refactor.
  - `opus` — review nghiệp vụ, tài liệu, kế hoạch, kiến trúc, review đối kháng.
  - `haiku` — tra cứu, tìm file, việc cơ học.
  - Alias được map trong `~/.claude/settings.json`: `opus`→`claude-opus-5`, `sonnet`→`claude-sonnet-5`, `haiku`→`claude-haiku-4-5-20251001`. Luôn truyền `model` tường minh khi gọi Agent (bỏ trống = kế thừa opus của main → tốn token). Ngoại lệ: `subagent_type: "fork"` luôn chạy model của main, không dùng fork cho task thực thi.
- **Ngưỡng context 50%**: mỗi task giao cho subagent phải đủ nhỏ để hoàn thành dưới 50% context. Nếu sắp vượt → dừng, trả về tóm tắt tiến độ + phần còn lại để giao cho agent mới. Main session tự xử lý, không nhắc user `/clear`: giữ context gọn và cập nhật `docs/specs/PROGRESS.md` sau mỗi mốc — session mới đọc file này để tiếp tục.
- **Tài liệu dự án**: tiến độ `docs/specs/PROGRESS.md`; spec từng phase `docs/specs/phase*.md`.
- **Chia nhỏ & song song**: việc độc lập chạy song song; agent cùng sửa file thì dùng worktree.
- **Kết quả trả về ngắn gọn**: file đã đổi, kết quả typecheck/test, vấn đề còn tồn — không dán lại code.
