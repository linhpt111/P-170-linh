# VDAgent

VDAgent là ứng dụng web phân tích dữ liệu chạy ngay trong trình duyệt, có trợ lý AI sinh truy vấn SQL từ câu hỏi bằng
ngôn ngữ tự nhiên. Người phân tích nhập dữ liệu một lần, rồi xem, kiểm tra chất lượng, truy vấn, lập trình Python và
hỏi trợ lý trên cùng một màn hình. Dữ liệu không rời khỏi máy: các bảng nằm trong DuckDB-WASM của trình duyệt, còn
mô hình ngôn ngữ chỉ nhận lược đồ (tên bảng, tên cột, kiểu), không nhận giá trị nào.

Đây là sản phẩm của đồ án tốt nghiệp *Nghiên cứu xây dựng hệ thống phân tích dữ liệu tích hợp trợ lý AI sinh truy vấn
SQL từ ngôn ngữ tự nhiên* (Trường Đại học Công nghệ, ĐHQGHN). Mã nguồn LaTeX của báo cáo nằm trong [thesis/](thesis/).

## Mục lục

- [Tính năng](#tính-năng)
- [Kiến trúc](#kiến-trúc)
- [Yêu cầu](#yêu-cầu)
- [Chạy dự án](#chạy-dự-án)
- [Chọn mô hình cho trợ lý](#chọn-mô-hình-cho-trợ-lý)
- [Chạy bằng Docker](#chạy-bằng-docker)
- [Kiểm thử](#kiểm-thử)
- [Đánh giá trợ lý](#đánh-giá-trợ-lý)
- [Cấu trúc thư mục](#cấu-trúc-thư-mục)
- [Xử lý sự cố](#xử-lý-sự-cố)
- [Giấy phép](#giấy-phép)

## Tính năng

- **Nhập dữ liệu một lần:** tệp CSV, TSV, JSON, NDJSON, Parquet, Excel (cả tệp nén gzip), cả một thư mục, dữ liệu
  mẫu có sẵn, MotherDuck. Qua máy chủ còn nhập được từ địa chỉ web, Amazon S3, Google Cloud Storage,
  HuggingFace, Google Sheets và các kết nối PostgreSQL, MySQL, MariaDB (chỉ đọc).
- **Preview:** xem bảng theo trang, sắp xếp, tìm kiếm, thống kê ở đầu mỗi cột, làm sạch theo cột.
- **Inspector:** chấm điểm sức khoẻ dữ liệu (đầy đủ, duy nhất, nhất quán) và liệt kê vấn đề. Mỗi vấn đề kèm một câu
  `SELECT` chỉ ra đúng các dòng lỗi.
- **SQL:** trình soạn có gợi ý theo lược đồ, biểu đồ, gợi ý tối ưu trước khi chạy, lịch sử, lưu kết quả thành bảng.
- **Notebook:** Python chạy trong trình duyệt bằng Pyodide (pandas, numpy, matplotlib), đọc và ghi cùng các bảng.
- **Trợ lý:** trả lời bằng câu SQL đã chạy, kết quả thật hiện ngay dưới câu lệnh. Chỉ câu lệnh đọc được chạy; câu lệnh
  lỗi được gửi lại mô hình sửa đúng một lần, kèm lược đồ và quan hệ giữa các bảng mà hệ thống tự tìm từ dữ liệu.
  Dùng được mô hình mở ngay trong trình duyệt (WebLLM), Ollama trên máy, hoặc mô hình dịch vụ.

## Kiến trúc

```text
Trình duyệt (React + Vite)
  Preview + Inspector · SQL · Notebook · Trợ lý
        │
  Lớp dữ liệu frontend/src/engine ── DuckDB-WASM (Web Worker), bảng lưu trong OPFS
                                  ├─ Pyodide (Web Worker)
                                  └─ WebLLM (Web Worker)
        │  chỉ gọi khi cần
Máy chủ (FastAPI, src/)
  /api/v1/remote       tải tệp từ xa, chống SSRF
  /api/v1/connections  PostgreSQL, MySQL, MariaDB ở chế độ chỉ đọc
  /api/v1/ai           chuyển tiếp tới mô hình dịch vụ
```

Giao diện **chạy được một mình**: mọi xử lý dữ liệu diễn ra trong trình duyệt. Máy chủ chỉ cần khi nhập dữ liệu
từ xa, đọc cơ sở dữ liệu nguồn hoặc dùng mô hình dịch vụ. Máy chủ chỉ lưu danh sách kết nối, không nhận bảng nào của
người dùng. Chi tiết: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), API: [docs/doc-api.md](docs/doc-api.md).

## Yêu cầu

| Thành phần | Phiên bản | Dùng cho |
|---|---|---|
| Node.js | 20 trở lên (Docker dùng 22) | Giao diện, kiểm thử Playwright, bộ đánh giá |
| Trình duyệt | Chrome hoặc Edge bản mới | Chạy ứng dụng; WebLLM cần WebGPU |
| Python | 3.11 trở lên (đã kiểm thử trên 3.13) | Máy chủ, kiểm thử pytest |
| Docker | tuỳ chọn | Kiểm thử tích hợp với CSDL thật, triển khai |
| Ollama | tuỳ chọn | Chạy mô hình mở trên máy |

## Chạy dự án

### 1. Giao diện (bắt buộc)

```bash
cd frontend
npm install
npm run dev
```

Mở <http://localhost:5173>. Ứng dụng dùng được ngay: nhập một tệp hoặc chọn dữ liệu mẫu ở thanh bên trái.

- Lần đầu mở Notebook, trình duyệt tải Python (khoảng 30 MB từ CDN jsDelivr).
- Lần đầu dùng mô hình trong trình duyệt, trình duyệt tải trọng số mô hình (khoảng 1 GB với mô hình mặc định). Giao
  diện hỏi ý kiến trước khi tải.
- Trên Windows PowerShell, nếu gặp lỗi *running scripts is disabled*, dùng `npm.cmd` và `npx.cmd` thay cho `npm` và
  `npx`.

### 2. Máy chủ (tuỳ chọn)

Chạy ở thư mục gốc của dự án, trong một cửa sổ terminal khác.

```bash
python -m venv .venv
source .venv/bin/activate            # Windows PowerShell: .\.venv\Scripts\Activate.ps1
pip install -r requirements.txt      # gồm cả thư viện kiểm thử và driver PostgreSQL/MySQL
cp .env.example .env                 # Windows PowerShell: Copy-Item .env.example .env
uvicorn src.main:app --reload --port 8000
```

- Kiểm tra: <http://localhost:8000/health>. Tài liệu API tương tác: <http://localhost:8000/docs>.
- Giao diện gọi máy chủ tại `http://localhost:8000/api/v1`. Muốn dùng địa chỉ khác, đặt biến `VITE_API_BASE_URL` khi
  chạy `npm run dev`, hoặc đổi trong Settings của ứng dụng.
- Có thể dùng `make run` thay cho lệnh `uvicorn` nếu máy có `make`.

Các biến môi trường chính trong `.env` (xem đầy đủ trong [.env.example](.env.example)):

| Biến | Ý nghĩa |
|---|---|
| `CORS_ORIGINS` | Địa chỉ giao diện được phép gọi máy chủ (mặc định cổng 5173) |
| `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GROQ_API_KEY`, `DEEPSEEK_API_KEY` | Khoá mô hình dịch vụ, dùng khi trình duyệt không gửi khoá. Mô hình mở không cần khoá |
| `ALLOW_CUSTOM_LLM_ENDPOINTS` | Cho phép trình duyệt tự chỉ định endpoint tương thích OpenAI (tắt trên máy chủ dùng chung) |
| `DATABASE_URL` | Nơi lưu danh sách kết nối: SQLite khi chạy cục bộ, PostgreSQL khi triển khai |
| `CONNECTION_SECRET_KEY` | Khoá mã hoá mật khẩu kết nối. Để trống thì máy chủ không lưu mật khẩu, mỗi lần dùng phải nhập lại |
| `DATA_ALLOW_PRIVATE_URLS` | Cho phép tải tệp từ địa chỉ nội bộ (chỉ nên bật khi cài cho một người dùng trên máy riêng) |

## Chọn mô hình cho trợ lý

Chọn nhà cung cấp và mô hình trong **Settings → AI** của ứng dụng.

| Nhà cung cấp | Cách dùng | Ghi chú |
|---|---|---|
| WebLLM (trong trình duyệt) | Chọn mô hình, ví dụ Qwen2.5-Coder 1.5B, rồi cho phép tải | Cần WebGPU; không cần máy chủ hay khoá API |
| Ollama (trên máy) | `ollama pull qwen2.5-coder:7b`, rồi `ollama serve` | Địa chỉ mặc định `http://localhost:11434`. Nếu giao diện không chạy ở localhost, đặt `OLLAMA_ORIGINS=<địa chỉ giao diện>` |
| Mô hình dịch vụ (OpenAI, Anthropic, Groq, DeepSeek) | Nhập khoá trong Settings, hoặc đặt khoá trong `.env` | Đi qua máy chủ (`/api/v1/ai`) |

Dù dùng nhà cung cấp nào, mô hình chỉ nhận lược đồ của các bảng; câu SQL luôn chạy trong trình duyệt.

## Chạy bằng Docker

Máy chủ (cổng 8000, dữ liệu kết nối lưu trong `./data`):

```bash
cp .env.example .env
docker compose up -d --build
```

Giao diện (nginx, cổng 8080). Địa chỉ máy chủ được gắn vào lúc build:

```bash
docker build -t vdagent-frontend --build-arg VITE_API_BASE_URL=http://localhost:8000/api/v1 frontend
docker run -d -p 8080:8080 vdagent-frontend
```

Khi tự triển khai trên máy chủ web khác, giữ hai header `Cross-Origin-Opener-Policy: same-origin` và
`Cross-Origin-Embedder-Policy: credentialless` như trong [frontend/nginx.conf](frontend/nginx.conf); thư viện
MotherDuck cần hai header này.

### Triển khai máy chủ lên Render (gói miễn phí)

[render.yaml](render.yaml) mô tả dịch vụ `vdagent-api`: build từ `Dockerfile`, vùng Singapore, kiểm tra
`/health`. Trên render.com chọn **New → Blueprint**, cấp quyền cho repository, chọn nhánh `vdagent` rồi
**Apply**. Địa chỉ máy chủ có dạng `https://vdagent-api.onrender.com`, API nằm ở `/api/v1`.

- Gói miễn phí ngủ sau 15 phút không có yêu cầu; yêu cầu đầu tiên sau đó chờ khoảng một phút.
- Ổ đĩa bị xoá mỗi lần khởi động lại, nên kết nối đã lưu trong SQLite mất theo. Muốn giữ, đặt
  `DATABASE_URL` trỏ tới một PostgreSQL bên ngoài.
- Khi giao diện chạy ở địa chỉ khác `localhost:5173`, thêm địa chỉ đó vào `CORS_ORIGINS` trong mục
  Environment của dịch vụ.
- Máy chủ không có đăng nhập: ai biết địa chỉ cũng gọi được. Đừng đặt khoá mô hình (`DEEPSEEK_API_KEY`...)
  trên máy chủ công khai; người dùng nhập khoá của mình trong Settings.

## Kiểm thử

Hệ thống được kiểm thử theo năm tầng. Hai tầng đầu dùng pytest ở thư mục gốc; ba tầng sau dùng Playwright trong
`frontend/`.

| Tầng | Kiểm tra điều gì | Tệp | Cần gì |
|---|---|---|---|
| Máy chủ | Các điểm cuối trả lời đúng và từ chối yêu cầu không hợp lệ | `tests/test_api/`, `tests/test_sources.py` | Python |
| Tích hợp | Đọc đúng PostgreSQL, MySQL, MariaDB thật và không ghi được vào chúng | `tests/integration/` | Docker |
| Động cơ dữ liệu | Lớp dữ liệu trong trình duyệt nhập, truy vấn và kiểm tra chất lượng đúng | `frontend/e2e/engine.spec.js` | Node.js |
| Đầu-cuối | Thao tác trên giao diện thật cho kết quả đúng, máy chủ được giả lập | `frontend/e2e/app.spec.js` | Node.js |
| Trực tiếp | Giao diện, máy chủ và cơ sở dữ liệu thật chạy cùng nhau | `frontend/e2e/live.spec.js` | Máy chủ đang chạy |

### Máy chủ

```bash
pytest                       # hoặc: make test
ruff check src/ tests/       # kiểm tra mã, giống CI
```

Kết quả mong đợi: 26 ca đạt. Các ca tích hợp hiện là *skipped* cho tới khi bật cơ sở dữ liệu thử (mục dưới).

### Tích hợp với PostgreSQL, MySQL, MariaDB thật

Tệp [tests/integration/docker-compose.yml](tests/integration/docker-compose.yml) dựng ba máy chủ dùng một lần ở các cổng
56432, 56306 và 56307, mỗi máy có bảng `orders` và các tài khoản chỉ đọc, có quyền ghi và quyền qua role. Mật khẩu
trong tệp chỉ dùng cho các máy chủ thử này.

```bash
docker compose -f tests/integration/docker-compose.yml up -d --wait
VDAGENT_TEST_DATABASES=1 pytest tests/integration    # PowerShell: $env:VDAGENT_TEST_DATABASES=1; pytest tests/integration
docker compose -f tests/integration/docker-compose.yml down -v
```

Kết quả mong đợi: 36 ca đạt.

### Giao diện và động cơ dữ liệu (Playwright)

```bash
cd frontend
npx playwright install chromium      # lần đầu
npm run test:e2e                     # engine.spec.js và app.spec.js, trên desktop và di động
npx playwright test e2e/engine.spec.js --project=desktop-chromium   # chỉ động cơ dữ liệu
npm run test:e2e:report              # mở báo cáo HTML của lần chạy gần nhất
```

Playwright tự khởi động `npm run dev` nếu giao diện chưa chạy. Máy chủ được giả lập, nên không cần chạy nó.
`live.spec.js` tự bỏ qua trong lệnh này.

### Kiểm thử trực tiếp

Chạy máy chủ ở cổng 8000 (mục [Máy chủ](#2-máy-chủ-cầu-nối-tuỳ-chọn)), rồi:

```bash
cd frontend
npm run test:e2e:live
```

Phần kiểm thử với cơ sở dữ liệu trong `live.spec.js` chỉ chạy khi các máy chủ thử ở mục tích hợp đang bật và biến
`VDAGENT_TEST_DATABASES=1` được đặt. Đổi địa chỉ máy chủ bằng `PLAYWRIGHT_API_BASE`.

### Kiểm tra giao diện bằng ảnh chụp

```bash
cd frontend
node scripts/visual-audit.mjs        # cần npm run dev đang chạy
```

Chương trình chụp mọi khung nhìn ở độ rộng máy tính và điện thoại, rồi báo khung nhìn nào bị tràn ngang. Ảnh được lưu
vào thư mục tạm của hệ thống, hoặc vào `UI_AUDIT_OUTPUT` nếu đặt biến này.

### Tích hợp liên tục

[.github/workflows/ci.yml](.github/workflows/ci.yml) chạy `ruff check` và `pytest` khi có push lên `main`, `develop`
hoặc pull request vào `main`.

## Đánh giá trợ lý

Hai bộ đánh giá mở chính ứng dụng trong Chromium và hỏi qua đúng hàm mà khung trợ lý sử dụng, nên kết quả phản ánh
toàn bộ quy trình: lời nhắc, kiểm tra chỉ đọc, vòng sửa lỗi và giới hạn thời gian. Câu trả lời được chấm theo độ chính
xác thực thi: so kết quả chạy câu lệnh, không so từng chữ.

**Bộ 46 câu hỏi của đồ án** ([eval/assistant/](eval/assistant/README.md)), cần `npm run dev` đang chạy:

```bash
node eval/assistant/run.mjs --check                                          # chỉ chạy đáp án, không cần mô hình
node eval/assistant/run.mjs --model qwen2.5-coder:7b --ollama http://127.0.0.1:11434
node eval/assistant/run.mjs --provider webllm --model Qwen2.5-Coder-1.5B-Instruct-q4f16_1-MLC
```

**100 câu hỏi của Spider** ([eval/spider/](eval/spider/README.md)). Dữ liệu Spider không nằm trong kho mã; `prepare.py`
tải và chuẩn bị nó vào `eval/spider/.data/`:

```bash
python eval/spider/prepare.py path/to/spider_data.zip 100 2026
node eval/spider/run.mjs --model qwen2.5-coder:7b --ollama http://127.0.0.1:11434
python eval/spider/prepare_relations.py path/to/spider_data.zip    # chấm phần tìm quan hệ giữa các bảng
node eval/spider/relations.mjs --split train
```

Kết quả được ghi vào [eval/results/](eval/results/). Kết quả chính ở nhiệt độ 0:

| Bộ câu hỏi | Qwen2.5-Coder 7B (Ollama, CPU) | 1.5B (Ollama, CPU) | 1.5B (WebLLM, GPU tích hợp) |
|---|---|---|---|
| 46 câu của đồ án, 36 câu có đáp án | 35/36 (97%) | 28/36 (78%) | 28/36 (78%) |
| 100 câu Spider | 71/100 | 55/100 | — |

Kết quả trên Spider chỉ là điểm tham chiếu: với 100 câu, sai số khoảng ±9 điểm phần trăm. Phân tích đầy đủ nằm ở
Chương 6 của báo cáo và trong README của từng bộ đánh giá.

Các lần chạy trên được thực hiện trước khi có bộ lọc phạm vi
([frontend/src/assistant/scope.js](frontend/src/assistant/scope.js)). Bộ lọc này trả lời ngay những câu rõ ràng không
liên quan đến dữ liệu, không cần gọi mô hình. Khi chạy riêng trên bộ 46 câu, bộ lọc vẫn chuyển cả 40 câu trong phạm vi
cho mô hình như trước, và từ chối cả 6 câu ngoài phạm vi.

## Cấu trúc thư mục

```text
├── frontend/                 Giao diện React + Vite, toàn bộ bàn làm việc dữ liệu
│   ├── src/engine/           DuckDB-WASM: nhập dữ liệu, SQL, danh mục, thống kê, Inspector, tìm quan hệ giữa bảng
│   ├── src/assistant/        Vòng trả lời của trợ lý và các nhà cung cấp mô hình
│   ├── src/preview/ sql/ notebook/ workbench/ settings/ services/ i18n/ styles/
│   ├── public/samples/       Dữ liệu mẫu (nạp được từ ứng dụng)
│   ├── public/examples/      Kho ví dụ câu hỏi và SQL cho trợ lý (từ tập train Spider)
│   ├── e2e/                  Kiểm thử Playwright: engine, app, live
│   └── scripts/visual-audit.mjs
├── src/                      Máy chủ FastAPI
│   ├── api/                  /ai, /remote, /connections
│   ├── sources/              Tải tệp từ xa; nguồn PostgreSQL, MySQL, MariaDB chỉ đọc
│   ├── storage/              Danh sách kết nối đã lưu (SQLite hoặc PostgreSQL)
│   ├── models/ services/     Schema Pydantic, mã hoá mật khẩu
│   ├── config.py             Cấu hình từ biến môi trường
│   └── main.py               Điểm vào ứng dụng
├── tests/                    pytest: máy chủ, nguồn dữ liệu, tích hợp với CSDL thật
├── eval/                     Bộ đánh giá trợ lý (assistant, spider) và kết quả
├── docs/                     Kiến trúc, API, thiết kế giao diện
├── thesis/                   Mã nguồn LaTeX của báo cáo đồ án (biên dịch bằng LuaLaTeX)
├── scripts/                  Hook ghi nhật ký dùng AI, chuyển SQLite sang PostgreSQL
├── Dockerfile, docker-compose.yml
└── requirements.txt, pyproject.toml
```

## Xử lý sự cố

- **Không dùng được mô hình trong trình duyệt:** trình duyệt cần hỗ trợ WebGPU (Chrome hoặc Edge bản mới). Nếu không,
  chọn Ollama hoặc mô hình dịch vụ.
- **Trợ lý báo không kết nối được Ollama:** chạy `ollama serve` và kiểm tra địa chỉ trong Settings → AI.
- **Không nhập được dữ liệu từ xa hoặc từ PostgreSQL, MySQL, MariaDB:** các chức năng này cần máy chủ. Kiểm tra
  <http://localhost:8000/health> và biến `CORS_ORIGINS`.
- **Dữ liệu không được lưu khi mở nhiều thẻ:** mỗi lúc chỉ một thẻ giữ được kho dữ liệu bền vững trong OPFS; dùng một
  thẻ cho mỗi không gian làm việc.
- **Các ca tích hợp bị skipped:** bật các máy chủ thử và đặt `VDAGENT_TEST_DATABASES=1`.

## Ghi nhật ký dùng AI

Kho mã giữ các hook ghi lại prompt khi dùng công cụ AI lập trình (cấu hình trong `.claude/`, `.cursor/`, `.codex/`,
`.gemini/`, `.github/hooks/`). Cài một lần sau khi clone bằng `bash scripts/setup_hooks.sh` (Windows PowerShell:
`powershell -ExecutionPolicy Bypass -File scripts\setup_hooks.ps1`). Nhật ký nằm trong các thư mục `.ai-log/`.

## Giấy phép

Mã nguồn phát hành theo giấy phép MIT. Các tệp kết quả trên Spider trong `eval/results/spider-*.json` trích câu hỏi và
đáp án của Spider nên theo giấy phép của Spider, CC BY-SA 4.0. Lớp LaTeX dùng cho báo cáo có giấy phép riêng tại
[thesis/LICENSE-uetgraduation.txt](thesis/LICENSE-uetgraduation.txt).
