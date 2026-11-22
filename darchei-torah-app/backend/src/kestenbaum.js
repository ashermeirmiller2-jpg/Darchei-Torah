const kestenbaumProfile = {
  id: 'torahanytime-rabbi-657',
  name: 'Rabbi Moshe Don Kestenbaum',
  description: 'The Olam Ha’Kavod series.',
  biography: '',
  photoUrl: 'https://files.torahanytime.com/flash/speakers/r-moshe-don-kestenbaum_photo_0480022b86ffe71a45972f6c81c8cea0',
  enabled: true,
  sortOrder: 0,
};
const olamSeries = { id: 'kestenbaum-olam-hakavod', name: 'Olam Ha’Kavod' };
function isOlamHaKavod(title) {
  const text = String(title || '').normalize('NFKD').replace(/\p{M}/gu, '')
    .replace(/&(?:rsquo|lsquo|apos|#39|#x27);/gi, '')
    .replace(/['’‘`״׳]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return /(?:^|\s)olam\s*ha\s*kavod(?:\s|$)/i.test(text);
}
function kestenbaumFolderPath(lecture) {
  return isOlamHaKavod(lecture?.title) ? [{ id: kestenbaumProfile.id, name: kestenbaumProfile.name }, olamSeries] : null;
}
module.exports = { kestenbaumProfile, olamSeries, isOlamHaKavod, kestenbaumFolderPath };
