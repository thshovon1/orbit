/** Maps platform / SoC model codes from getprop to marketing names. Best-effort, offline. */
const SOC: Record<string, string> = {
  // Qualcomm
  sm8750: "Snapdragon 8 Elite", sun: "Snapdragon 8 Elite", sm8650: "Snapdragon 8 Gen 3", pineapple: "Snapdragon 8 Gen 3",
  sm8550: "Snapdragon 8 Gen 2", kalama: "Snapdragon 8 Gen 2", sm8475: "Snapdragon 8+ Gen 1", sm8450: "Snapdragon 8 Gen 1",
  taro: "Snapdragon 8 Gen 1", sm8350: "Snapdragon 888", lahaina: "Snapdragon 888", sm8250: "Snapdragon 865", kona: "Snapdragon 865",
  sm8150: "Snapdragon 855", msmnile: "Snapdragon 855", sdm845: "Snapdragon 845", sm7675: "Snapdragon 7+ Gen 3",
  sm7550: "Snapdragon 7 Gen 3", sm7475: "Snapdragon 7+ Gen 2", sm7450: "Snapdragon 7 Gen 1", sm7325: "Snapdragon 778G",
  sm7225: "Snapdragon 750G", sm6450: "Snapdragon 6 Gen 1", sm6375: "Snapdragon 695", holi: "Snapdragon 695",
  sm6225: "Snapdragon 680", bengal: "Snapdragon 662/665", sm4450: "Snapdragon 4 Gen 2", sm4375: "Snapdragon 4 Gen 1",
  trinket: "Snapdragon 665", lito: "Snapdragon 765G", atoll: "Snapdragon 720G", sdm660: "Snapdragon 660", msm8998: "Snapdragon 835",
  msm8996: "Snapdragon 820", msm8953: "Snapdragon 625", parrot: "Snapdragon 7 Gen 1 / 6 Gen 1", crow: "Snapdragon 7 Gen 3", cliffs: "Snapdragon 8s Gen 3",
  // Google Tensor
  zuma: "Google Tensor G3", zumapro: "Google Tensor G4", gs201: "Google Tensor G2", gs101: "Google Tensor", laguna: "Google Tensor G5",
  // Samsung Exynos
  s5e9945: "Exynos 2400", s5e9925: "Exynos 2200", exynos2100: "Exynos 2100", exynos990: "Exynos 990", s5e8845: "Exynos 1480",
  s5e8835: "Exynos 1380", s5e8825: "Exynos 1280", exynos9825: "Exynos 9825", exynos9820: "Exynos 9820", exynos850: "Exynos 850",
  // MediaTek
  mt6991: "Dimensity 9400", mt6989: "Dimensity 9300", mt6985: "Dimensity 9200", mt6983: "Dimensity 9000", mt6897: "Dimensity 8300",
  mt6896: "Dimensity 8200", mt6895: "Dimensity 8100", mt6893: "Dimensity 1200", mt6886: "Dimensity 7200", mt6878: "Dimensity 7300",
  mt6877: "Dimensity 900/1080", mt6855: "Dimensity 7020/930", mt6853: "Dimensity 720", mt6835: "Dimensity 6100+", mt6833: "Dimensity 700/6020",
  mt6789: "Helio G99", mt6785: "Helio G90T/G95", mt6781: "Helio G96", mt6769: "Helio G85/G88", mt6768: "Helio G80/P65", mt6765: "Helio P35/G35",
  mt6762: "Helio P22", mt6771: "Helio P60/P70",
  // Unisoc
  ums9230: "Unisoc T606", ums9620: "Unisoc T820", ums512: "Unisoc T618", ums312: "Unisoc T310", sp9863a: "Unisoc SC9863A", ums9230e: "Unisoc T615",
};

export function socName(...codes: (string | undefined)[]): string {
  for (const c of codes) {
    if (!c) continue;
    const key = c.toLowerCase().trim();
    if (SOC[key]) return SOC[key];
    const mt = /^mt\d{4}/.exec(key);
    if (mt && SOC[mt[0]]) return SOC[mt[0]];
  }
  const first = codes.find(Boolean);
  return first ? first.toUpperCase() : "Unknown SoC";
}

export function vendorOf(codes: (string | undefined)[]): "qualcomm" | "mediatek" | "samsung" | "google" | "unisoc" | "other" {
  const name = socName(...codes);
  if (name.startsWith("Snapdragon")) return "qualcomm";
  if (name.startsWith("Dimensity") || name.startsWith("Helio")) return "mediatek";
  if (name.startsWith("Exynos")) return "samsung";
  if (name.startsWith("Google")) return "google";
  if (name.startsWith("Unisoc")) return "unisoc";
  return "other";
}
