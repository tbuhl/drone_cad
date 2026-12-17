// Regional vendor registry.
// Links are built as *search* URLs (shop search, or a site-restricted web search
// where the shop's own search URL format is not stable). This avoids dead deep
// links when shops reorganise their catalogue; manufacturer product pages are
// stored per component in library.js.

export const REGIONS = {
  eu:   { id: 'eu',   name: 'Europe',        currency: 'EUR', symbol: '€', note: 'Indicative EU street prices incl. ~20 % VAT' },
  na:   { id: 'na',   name: 'North America', currency: 'USD', symbol: '$', note: 'Indicative US street prices, excl. sales tax' },
  asia: { id: 'asia', name: 'Asia (direct)', currency: 'USD', symbol: '$', note: 'Indicative factory-direct prices, excl. shipping & import duty' },
};

// USD → EUR exchange rate. Static default; the app replaces it with the daily
// ECB reference rate when online (see platform.js fetchFx).
export const FX = { eurPerUsd: 0.93, date: null, source: 'static default' };
export function setFx(f) { if (f && f.eurPerUsd > 0.3 && f.eurPerUsd < 3) Object.assign(FX, f); }
const EU_VAT = 1.2, ASIA_DIRECT = 0.86;

// Price conversion from the stored USD street price.
export function regionalPrice(usd, region) {
  if (usd == null) return null;
  if (region === 'eu') return usd * FX.eurPerUsd * EU_VAT;   // FX × VAT/import
  if (region === 'asia') return usd * ASIA_DIRECT;           // factory direct
  return usd;
}
// Inverse: a local price (as entered by a user in the region's currency) → stored USD.
export function usdFromLocal(price, region) {
  if (price == null) return null;
  if (region === 'eu') return price / (FX.eurPerUsd * EU_VAT);
  if (region === 'asia') return price / ASIA_DIRECT;
  return price;
}

const site = (domain) => (q) => `https://www.google.com/search?q=${encodeURIComponent(`site:${domain} ${q}`)}`;
const shopify = (base) => (q) => `${base}/search?q=${encodeURIComponent(q)}`;
const gshop = (gl) => (q) => `https://www.google.com/search?tbm=shop&gl=${gl}&hl=en&q=${encodeURIComponent(q)}`;

export const VENDORS = {
  // ---------------------------------------------------------------- Europe
  robotshop_eu: { name: 'RobotShop EU',            region: 'eu', country: 'FR', home: 'https://eu.robotshop.com', link: shopify('https://eu.robotshop.com') },
  gensace_eu:   { name: 'Gens Ace / Tattu EU',     region: 'eu', country: 'DE', home: 'https://gensace.de',        link: shopify('https://gensace.de') },
  fpv24:        { name: 'FPV24',                   region: 'eu', country: 'DE', home: 'https://www.fpv24.com',     link: site('fpv24.com') },
  unmannedtech: { name: 'Unmanned Tech',           region: 'eu', country: 'UK', home: 'https://www.unmannedtechshop.co.uk', link: site('unmannedtechshop.co.uk') },
  easycomp_eu:  { name: 'Easy Composites EU',      region: 'eu', country: 'NL', home: 'https://www.easycomposites.eu', link: site('easycomposites.eu') },
  rg:           { name: 'R&G Faserverbundwerkstoffe', region: 'eu', country: 'DE', home: 'https://www.r-g.de', link: site('r-g.de') },
  castro:       { name: 'Castro Composites',       region: 'eu', country: 'ES', home: 'https://www.castrocompositesshop.com', link: site('castrocompositesshop.com') },
  nkon:         { name: 'NKON',                    region: 'eu', country: 'NL', home: 'https://www.nkon.nl',       link: site('nkon.nl') },
  amazon_de:    { name: 'Amazon.de',               region: 'eu', country: 'DE', home: 'https://www.amazon.de',     link: (q) => `https://www.amazon.de/s?k=${encodeURIComponent(q)}` },
  ebay_de:      { name: 'eBay.de',                 region: 'eu', country: 'DE', home: 'https://www.ebay.de',       link: (q) => `https://www.ebay.de/sch/i.html?_nkw=${encodeURIComponent(q)}` },
  gshop_eu:     { name: 'Price comparison (EU)',   region: 'eu', country: 'EU', home: 'https://shopping.google.com', link: gshop('de') },

  // --------------------------------------------------------- North America
  robotshop:    { name: 'RobotShop',               region: 'na', country: 'US', home: 'https://www.robotshop.com', link: shopify('https://www.robotshop.com') },
  getfpv:       { name: 'GetFPV',                  region: 'na', country: 'US', home: 'https://www.getfpv.com',    link: site('getfpv.com') },
  genstattu:    { name: 'Tattu US (genstattu)',    region: 'na', country: 'US', home: 'https://genstattu.com',     link: site('genstattu.com') },
  hwdirect:     { name: 'Hobbywing Direct (US)',   region: 'na', country: 'US', home: 'https://www.hobbywingdirect.com', link: shopify('https://www.hobbywingdirect.com') },
  rockwest:     { name: 'Rock West Composites',    region: 'na', country: 'US', home: 'https://www.rockwestcomposites.com', link: site('rockwestcomposites.com') },
  dragonplate:  { name: 'DragonPlate',             region: 'na', country: 'US', home: 'https://dragonplate.com',  link: site('dragonplate.com') },
  acp:          { name: 'ACP Composites',          region: 'na', country: 'US', home: 'https://www.acpcomposites.com', link: site('acpcomposites.com') },
  battstore:    { name: '18650 Battery Store',     region: 'na', country: 'US', home: 'https://www.18650batterystore.com', link: site('18650batterystore.com') },
  amazon_us:    { name: 'Amazon.com',              region: 'na', country: 'US', home: 'https://www.amazon.com',    link: (q) => `https://www.amazon.com/s?k=${encodeURIComponent(q)}` },
  gshop_na:     { name: 'Price comparison (US)',   region: 'na', country: 'US', home: 'https://shopping.google.com', link: gshop('us') },

  // ------------------------------------------------------------------ Asia
  tmotor:       { name: 'T-Motor official store',  region: 'asia', country: 'CN', home: 'https://store.tmotor.com', link: site('store.tmotor.com') },
  ligpower:     { name: 'LIGPOWER (T-Motor)',      region: 'asia', country: 'CN', home: 'https://www.ligpower.com', link: site('ligpower.com') },
  hobbywing:    { name: 'Hobbywing official',      region: 'asia', country: 'CN', home: 'https://www.hobbywing.com', link: site('hobbywing.com') },
  grepow:       { name: 'Grepow / Tattu factory',  region: 'asia', country: 'CN', home: 'https://www.grepow.com',   link: site('grepow.com') },
  holybro:      { name: 'Holybro official',        region: 'asia', country: 'CN', home: 'https://holybro.com',      link: shopify('https://holybro.com') },
  cubepilot:    { name: 'CubePilot',               region: 'asia', country: 'HK/AU', home: 'https://www.cubepilot.org', link: site('cubepilot.org') },
  aliexpress:   { name: 'AliExpress',              region: 'asia', country: 'CN', home: 'https://www.aliexpress.com', link: (q) => `https://www.aliexpress.com/wholesale?SearchText=${encodeURIComponent(q)}` },
  robu:         { name: 'Robu.in',                 region: 'asia', country: 'IN', home: 'https://robu.in',          link: site('robu.in') },
  // Heavy-lift / eVTOL-class makers (direct sales, mostly by enquiry)
  mejzlik:      { name: 'Mejzlik (sales enquiry)', region: 'eu', country: 'CZ', home: 'https://www.mejzlik.eu', link: () => 'https://www.mejzlik.eu/sales-contact' },
  emrax:        { name: 'EMRAX (direct)',          region: 'eu', country: 'SI', home: 'https://emrax.com', link: () => 'https://emrax.com/downloads/' },
  emsiso:       { name: 'Emsiso',                  region: 'eu', country: 'SI', home: 'https://www.emsiso.com', link: site('emsiso.com') },
  nxtech:       { name: 'NX Technologies',         region: 'eu', country: 'CZ', home: 'https://nx-tech.com', link: site('nx-tech.com') },
  dti:          { name: 'Drivetrain Innovation',   region: 'eu', country: 'HU', home: 'https://drivetraininnovation.com', link: site('drivetraininnovation.com') },
  unitek:       { name: 'Unitek',                  region: 'eu', country: 'DE', home: 'https://www.unitek-industrie-elektronik.de', link: site('unitek-industrie-elektronik.de') },
  cascadia:     { name: 'Cascadia Motion',         region: 'na', country: 'US', home: 'https://www.cascadiamotion.com', link: site('cascadiamotion.com') },
  madmotor:     { name: 'MAD Components',          region: 'asia', country: 'CN', home: 'https://mad-motor.com', link: shopify('https://mad-motor.com') },
  gshop_asia:   { name: 'Price comparison (SG)',   region: 'asia', country: 'SG', home: 'https://shopping.google.com', link: gshop('sg') },
};

// Default vendor sets per brand / goods type. Components may override with `vendors`.
export const VENDOR_SETS = {
  tmotor:    { eu: ['robotshop_eu', 'fpv24', 'gshop_eu'],        na: ['robotshop', 'getfpv', 'gshop_na'],   asia: ['tmotor', 'ligpower', 'aliexpress'] },
  hobbywing: { eu: ['unmannedtech', 'ebay_de', 'gshop_eu'],      na: ['hwdirect', 'gshop_na'],              asia: ['hobbywing', 'aliexpress'] },
  tattu:     { eu: ['gensace_eu', 'gshop_eu'],                   na: ['genstattu', 'getfpv', 'gshop_na'],   asia: ['grepow', 'aliexpress'] },
  liion:     { eu: ['nkon', 'gshop_eu'],                         na: ['battstore', 'gshop_na'],             asia: ['aliexpress', 'gshop_asia'] },
  carbon:    { eu: ['easycomp_eu', 'rg', 'castro'],              na: ['rockwest', 'dragonplate', 'acp'],    asia: ['aliexpress', 'gshop_asia'] },
  avionics:  { eu: ['unmannedtech', 'robotshop_eu', 'gshop_eu'], na: ['robotshop', 'getfpv', 'gshop_na'],   asia: ['holybro', 'cubepilot', 'aliexpress'] },
  holybro:   { eu: ['unmannedtech', 'robotshop_eu', 'gshop_eu'], na: ['getfpv', 'robotshop', 'gshop_na'],   asia: ['holybro', 'aliexpress'] },
  mejzlik:   { eu: ['mejzlik', 'gshop_eu'],                    na: ['mejzlik', 'gshop_na'],               asia: ['mejzlik', 'gshop_asia'] },
  emrax:     { eu: ['emrax', 'gshop_eu', 'ebay_de'],            na: ['emrax', 'gshop_na'],                 asia: ['emrax', 'gshop_asia'] },
  mad:       { eu: ['madmotor', 'gshop_eu'],                    na: ['madmotor', 'robotshop', 'gshop_na'],  asia: ['madmotor', 'aliexpress'] },
  payload:   { eu: ['unmannedtech', 'gshop_eu'],                na: ['robotshop', 'gshop_na'],             asia: ['aliexpress', 'gshop_asia'] },
  generic:   { eu: ['amazon_de', 'ebay_de', 'gshop_eu'],         na: ['amazon_us', 'gshop_na'],             asia: ['aliexpress', 'gshop_asia'] },
};

export function vendorLinks(item, region) {
  const set = item.vendors?.[region] || VENDOR_SETS[item.vendorSet || 'generic'][region] || [];
  const q = item.q || `${item.brand || ''} ${item.model}`.trim();
  return set.filter((k) => VENDORS[k]).map((k) => ({ key: k, name: VENDORS[k].name, country: VENDORS[k].country, url: VENDORS[k].link(q) }));
}
