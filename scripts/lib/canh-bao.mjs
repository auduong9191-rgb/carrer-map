// ============================================================================
// CẢNH BÁO VẬN HÀNH — mọi thứ hỏng đều đổ về đây, rồi đẩy ra Telegram.
//
// Vì sao cần: trước đây lỗi chỉ nằm rải rác trong log GitHub Actions. Bài không
// lên sóng mà không ai biết, Google Trends chết âm thầm, slot bị bỏ qua lặng lẽ.
// Module này gom tất cả về một chỗ và báo ngay.
// ============================================================================
import { guiTin } from "./telegram.mjs";

const MUC = { nang: "🔴", vua: "🟠", nhe: "🟡" };

const hangDoi = [];

// Ghi lại một sự cố. KHÔNG gửi ngay — gom lại rồi gửi một lần cuối lần chạy,
// để một agent hỏng 20 chỗ không bắn ra 20 thông báo.
export function ghiCanhBao({ muc = "vua", nguon, viec, chiTiet }) {
  const mv = { muc, nguon, viec, chiTiet: String(chiTiet || "").slice(0, 400) };
  hangDoi.push(mv);
  console.warn(`   ${MUC[muc] || "•"} [${nguon}] ${viec}: ${mv.chiTiet}`);
}

// Sự cố cần biết NGAY (bài không lên được, token hết hạn) — gửi luôn, không đợi.
export async function canhBaoNgay({ nguon, viec, chiTiet }) {
  ghiCanhBao({ muc: "nang", nguon, viec, chiTiet });
  await guiTin(`🔴 <b>${nguon}</b>\n${viec}\n<i>${String(chiTiet || "").slice(0, 500)}</i>`);
}

export function soCanhBao() {
  return hangDoi.length;
}

// Gọi ở cuối mỗi agent. Không có gì thì im lặng — không gửi tin "mọi thứ ổn".
export async function guiTongKetCanhBao(tenAgent) {
  if (hangDoi.length === 0) return;
  const nhom = {};
  for (const c of hangDoi) {
    const key = `${c.muc}|${c.viec}`;
    nhom[key] = nhom[key] || { ...c, soLan: 0, viDu: [] };
    nhom[key].soLan++;
    if (nhom[key].viDu.length < 3) nhom[key].viDu.push(c.chiTiet);
  }
  const dong = Object.values(nhom).map((n) => {
    const dem = n.soLan > 1 ? ` (×${n.soLan})` : "";
    return `${MUC[n.muc]} ${n.viec}${dem}\n   <i>${n.viDu.join(" · ").slice(0, 300)}</i>`;
  });
  await guiTin(`⚠️ <b>${tenAgent}</b> — ${hangDoi.length} cảnh báo\n\n${dong.join("\n")}`);
  hangDoi.length = 0;
}

// Bọc quanh main() của mọi agent: lỗi chết người cũng phải báo ra Telegram
// trước khi thoát, chứ không chỉ nằm trong log Actions.
export function chay(tenAgent, main) {
  main()
    .then(async () => {
      await guiTongKetCanhBao(tenAgent);
    })
    .catch(async (err) => {
      console.error("LỖI:", err?.message || err);
      try {
        await guiTin(
          `🔴 <b>${tenAgent} DỪNG GIỮA CHỪNG</b>\n<i>${String(err?.message || err).slice(0, 600)}</i>`
        );
        await guiTongKetCanhBao(tenAgent);
      } catch {}
      process.exit(1);
    });
}
