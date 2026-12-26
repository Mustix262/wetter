/* Luftqualität und Pollen (Copernicus CAMS über Open-Meteo). */

const AIR = [[20, 'gut'], [40, 'ordentlich'], [60, 'mäßig'], [80, 'schlecht'], [100, 'sehr schlecht'], [Infinity, 'extrem schlecht']];

// Grobe Richtwerte in Pollen pro Kubikmeter: ab wann „mittel“, ab wann „hoch“
const POLLEN = [['alder_pollen', 'Erle', 10, 100], ['birch_pollen', 'Birke', 10, 100], ['grass_pollen', 'Gräser', 20, 50], ['mugwort_pollen', 'Beifuß', 10, 50], ['ragweed_pollen', 'Ambrosia', 10, 50], ['olive_pollen', 'Olive', 20, 100]];
export const POLLEN_KEYS = POLLEN.map(([key]) => key);

/** { index, level 0–5, name, dust, fine, ozone, pollen: [{ name, level: 'gering' | 'mittel' | 'hoch' }] } */
export function readAir(raw) {
  const c = raw?.current ?? {};
  const index = c.european_aqi;
  const level = index == null ? -1 : AIR.findIndex(([limit]) => index <= limit);
  const rank = { hoch: 0, mittel: 1, gering: 2 };
  const pollen = POLLEN.flatMap(([key, name, medium, high]) => {
    const most = Math.max(0, ...(raw?.hourly?.[key] ?? []).filter((v) => v != null));
    return most < 1 ? [] : [{ name, level: most < medium ? 'gering' : most < high ? 'mittel' : 'hoch' }];
  }).sort((a, b) => rank[a.level] - rank[b.level]);
  return { index: index ?? null, level, name: AIR[level]?.[1] ?? null, fine: c.pm2_5 ?? null, dust: c.pm10 ?? null, ozone: c.ozone ?? null, pollen };
}
