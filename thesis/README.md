# Đồ án tốt nghiệp — VDAgent

Mã nguồn LaTeX của đồ án, viết theo mẫu
[uet-graduation-latex](https://github.com/leduyquang753/uet-graduation-latex) (lớp `uetgraduation`, giấy phép MIT,
xem `LICENSE-uetgraduation.txt`).

## Trước khi nộp

Điền thông tin thật thay cho các chỗ trong ngoặc vuông:

- `main.tex`: `\studentname`, `\supervisor` (và `\year` nếu bảo vệ năm khác 2026).
- `chapters/00-front.tex`: họ tên ở cuối Lời cam đoan.

## Biên dịch

Lớp tài liệu cần **LuaLaTeX** và phông **Times New Roman** (có sẵn trên Windows; trên Linux cài gói
`ttf-mscorefonts-installer`).

```bash
latexmk -lualatex main.tex      # hoặc: lualatex main.tex (chạy hai lần)
```

Cần một bản TeX đầy đủ: [MiKTeX](https://miktex.org) hoặc [TeX Live](https://tug.org/texlive/). Các gói dùng thêm
ngoài lớp mẫu: `xcolor`, `array`, `tabularx`, `multirow`, `listings`, `url` và thư viện TikZ `positioning`,
`arrows.meta`, `shapes.geometric`, `shapes.multipart`, `fit`, `backgrounds`.

Trên Overleaf: tải lên tệp zip của thư mục này (New Project → Upload Project), rồi chọn Menu → Compiler → LuaLaTeX.
Nơi không có Times New Roman (Overleaf, Linux), lớp tài liệu tự dùng TeX Gyre Termes, phông có cùng kích thước chữ.

## Cấu trúc

| Tệp | Nội dung |
| --- | --- |
| `main.tex` | Cấu hình, trang bìa, mục lục, danh mục từ viết tắt |
| `chapters/00-front.tex` | Lời cam đoan, lời cảm ơn, tóm tắt, abstract |
| `chapters/01-gioi-thieu.tex` … `07-ket-luan.tex` | Bảy chương |
| `chapters/references.tex` | Tài liệu tham khảo |
| `chapters/appendix.tex` | Phụ lục: API của máy chủ cầu nối, hàm Python của sổ tay, biến cấu hình |
| `figures/` | Ảnh chụp giao diện (chụp tự động bằng Playwright; ảnh trợ lý dùng mô hình giả, như ghi trong Chương 5) |

Trang bìa và phần mở đầu đánh số La Mã (bìa không in số); từ Chương 1 đánh số Ả Rập.
