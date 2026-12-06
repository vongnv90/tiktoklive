// ===============================================================
//  Chuẩn hoá bình luận và khớp lệnh game
// ===============================================================

// Chuẩn hoá: viết thường, bỏ dấu tiếng Việt, gộp khoảng trắng,
// bỏ dấu câu / emoji ở hai đầu. "CHO CHÓ ĂN!!!" -> "cho cho an"
export function normalizeText(input) {
  return String(input ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/đ/g, 'd')
    .replace(/\s+/g, ' ')
    .replace(/^[^a-z0-9]+|[^a-z0-9]+$/g, '')
    .trim();
}

// Tạo bảng tra: từ khoá đã chuẩn hoá -> tên lệnh (feedDog, catWake, ...)
export function buildCommandIndex(commands = {}) {
  const index = new Map();
  for (const [key, def] of Object.entries(commands)) {
    for (const kw of def.keywords || []) {
      const norm = normalizeText(kw);
      if (norm) index.set(norm, key);
    }
  }
  return index;
}
