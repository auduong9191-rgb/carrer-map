// ============================================================================
// AGENT VIẾT LẠI — chạy khi Âu Dương bấm ✏️ Gợi ý sửa trên Telegram,
// hoặc điền cột "Gợi ý sửa" rồi đổi trạng thái sang "Chờ viết lại" trên Notion.
//
// Cùng một hàng đợi, hai cửa vào. Agent này không cần biết yêu cầu đến từ đâu —
// nó chỉ quét các dòng đang ở trạng thái "Chờ viết lại".
//
// Được gọi bằng repository_dispatch từ webhook Vercel, nên toàn bộ quy tắc văn
// phong vẫn nằm đúng một chỗ là repo này, không nhân đôi sang Vercel.
// ============================================================================
import { DS, C, TT, MUC_TIEU, NGAN_SACH_TOKEN, SO_VONG_VIET_LAI_TOI_DA } from "./lib/cau-hinh.mjs";
import {
  docTatCa, capNhatTrang, propText, propSelect, propNumber,
  layTitle, layText, laySelect, layDate, layNumber,
} from "./lib/notion.mjs";
import { hoiGemini } from "./lib/gemini.mjs";
import { vanPhongChoBai } from "./lib/van-phong.mjs";
import { dungTheChu, docTheChu } from "./lib/media.mjs";
import { guiTin, dungTinDuyet, nutDuyet } from "./lib/telegram.mjs";
import { ghiCanhBao, chay } from "./lib/canh-bao.mjs";

async function main() {
  const rows = await docTatCa(DS.noiDung, {
    filter: { property: C.trangThai, select: { equals: TT.choVietLai } },
  });
  console.log(`${rows.length} bài chờ viết lại`);
  if (rows.length === 0) return;

  for (const r of rows) {
    const b = docDong(r);
    const vong = b.soVong + 1;

    if (vong > SO_VONG_VIET_LAI_TOI_DA) {
      await capNhatTrang(b.pageId, { [C.trangThai]: propSelect(TT.choDuyetNoiDung) });
      await guiTin(
        `🔁 <b>Đã viết lại ${SO_VONG_VIET_LAI_TOI_DA} lần</b> — ${b.tieuDe}\n` +
        `Quá số vòng cho phép. Thường tới mức này là chất liệu hoặc góc nhìn có vấn đề chứ không phải câu chữ.\n` +
        `Chị viết tay, hoặc bấm 🗑 Bỏ để đưa chủ đề về kho dùng lại tuần sau bằng góc khác.`
      );
      continue;
    }

    console.log(`Viết lại vòng ${vong}: ${b.tieuDe}`);
    try {
      const soMucTieu = MUC_TIEU.find((m) => m.ten === b.mucTieu)?.id;
      const vanPhong = await vanPhongChoBai({ mucTieu: soMucTieu, gocNhin: b.gocNhin });

      const kq = await hoiGemini(
        `Bạn sửa lại một caption đã viết cho Tiara Edu, theo đúng lời dặn của người duyệt.

=== VĂN PHONG BẮT BUỘC ===
${vanPhong}

=== BẢN HIỆN TẠI ===
${b.caption}

=== LỜI DẶN CỦA NGƯỜI DUYỆT ===
${b.goiYSua}

Sửa đúng theo lời dặn. Giữ nguyên những phần không được nhắc tới. Không viết lại từ đầu nếu lời dặn chỉ nói về một đoạn.

Trả về ĐÚNG một object JSON:
{"caption": "bản đã sửa, đầy đủ"}`,
        { nhan: `Viết lại ${b.gioDang}`, maxOutputTokens: NGAN_SACH_TOKEN.vietLai, json: true, truongBatBuoc: ["caption"] }
      );
      if (!kq) throw new Error("Gemini không sửa được sau khi đã thử lại");

      const capMoi = String(kq.duLieu.caption).trim();
      const props = {
        [C.caption]: propText(capMoi),
        [C.trangThai]: propSelect(TT.choDuyetNoiDung),
        [C.soVongVietLai]: propNumber(vong),
        [C.goiYSua]: propText(""),
      };

      // Clip: thẻ chữ phải rút lại từ caption mới, không giữ thẻ cũ.
      if (b.dinhDang === "Clip") {
        const cu = docTheChu(b.theChu);
        const the = await hoiGemini(
          `Caption vừa được sửa lại:\n\n"""\n${capMoi}\n"""\n\nRút lại thẻ chữ cho clip theo caption MỚI này. Đúng 3 ý, mỗi ý heading dưới 10 chữ và detail một câu dưới 20 chữ. TUYỆT ĐỐI KHÔNG emoji.\n\nTrả về ĐÚNG một object JSON:\n{"cardTitle":"...","cardItems":[{"heading":"...","detail":"..."}],"cardNote":"...","nhanManh":false}`,
          { nhan: `Thẻ chữ lại ${b.gioDang}`, maxOutputTokens: NGAN_SACH_TOKEN.theChu, json: true, truongBatBuoc: ["cardTitle", "cardItems"] }
        );
        if (the) {
          props[C.theChu] = propText(dungTheChu({
            cardTitle: the.duLieu.cardTitle,
            cardItems: the.duLieu.cardItems,
            cardNote: the.duLieu.cardNote || "",
            nhanManh: !!the.duLieu.nhanManh,
            coGiongDoc: cu.coGiongDoc,
            kichBanGiongDoc: cu.kichBanGiongDoc,
          }));
        }
      }

      await capNhatTrang(b.pageId, props);
      b.caption = capMoi;
      await guiTin(`🔁 <b>Bản sửa lần ${vong}</b>\n\n${dungTinDuyet(b)}`, { nutBam: nutDuyet(b.pageId) });
    } catch (err) {
      ghiCanhBao({ muc: "vua", nguon: "Viết lại", viec: "Không sửa được", chiTiet: `${b.tieuDe}: ${err.message}` });
      await capNhatTrang(b.pageId, { [C.trangThai]: propSelect(TT.choDuyetNoiDung) });
    }
  }
}

function docDong(r) {
  const p = r.properties;
  return {
    pageId: r.id,
    tieuDe: layTitle(p[C.tieuDe]),
    ngayDang: layDate(p[C.ngayDang]),
    gioDang: laySelect(p[C.gioDang]),
    dinhDang: laySelect(p[C.dinhDang]),
    mucTieu: laySelect(p[C.mucTieu]),
    gocNhin: laySelect(p[C.gocNhin]),
    caption: layText(p[C.caption]),
    theChu: layText(p[C.theChu]),
    goiYSua: layText(p[C.goiYSua]),
    canCu: layText(p[C.canCu]),
    soVong: layNumber(p[C.soVongVietLai]),
  };
}

chay("Viết lại", main);
