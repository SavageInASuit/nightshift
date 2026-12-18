// The hand-made town. Everything is in tiles (16px). Roads are axis-aligned
// rectangles; the builder fills the blocks between them with buildings and gives
// each one a Japanese-style address (district chōme-block-number).

export const MAP_WIDTH = 128;
export const MAP_HEIGHT = 128;
export const SEED = 1989;

const horizontal = (name, jp, y, x0, x1, width, kind) => ({ name, jp, x: x0, y, w: x1 - x0, h: width, kind, axis: 'h' });
const vertical = (name, jp, x, y0, y1, width, kind) => ({ name, jp, x, y: y0, w: width, h: y1 - y0, kind, axis: 'v' });

export const ROADS = [
    // Main roads: four lanes with pavements and sodium street lamps.
    horizontal('Honchō-dōri', '本町通り', 24, 6, 122, 4, 'main'),
    horizontal('Ekimae-dōri', '駅前通り', 62, 6, 122, 4, 'main'),
    horizontal('Minato-dōri', '港通り', 112, 6, 122, 4, 'main'),
    vertical('Sakura-dōri', '桜通り', 30, 6, 116, 4, 'main'),
    vertical('Chūō-dōri', '中央通り', 72, 6, 116, 4, 'main'),
    vertical('Kōwa-dōri', '幸和通り', 106, 6, 116, 4, 'main'),

    // Back streets: two narrow lanes, no pavement, telephone poles.
    horizontal('', '', 6, 6, 122, 2, 'street'),
    horizontal('', '', 14, 6, 30, 2, 'street'),
    horizontal('', '', 14, 76, 106, 2, 'street'),
    horizontal('', '', 42, 6, 76, 2, 'street'),
    horizontal('', '', 44, 110, 122, 2, 'street'),
    horizontal('', '', 80, 6, 122, 2, 'street'),
    horizontal('', '', 96, 6, 106, 2, 'street'),
    horizontal('', '', 52, 34, 50, 2, 'street'),
    vertical('', '', 6, 6, 112, 2, 'street'),
    vertical('', '', 120, 6, 112, 2, 'street'),
    vertical('', '', 18, 6, 62, 2, 'street'),
    vertical('', '', 50, 6, 112, 2, 'street'),
    vertical('', '', 88, 28, 112, 2, 'street'),
    vertical('', '', 18, 80, 112, 2, 'street'),
    vertical('', '', 60, 80, 96, 2, 'street'),
    vertical('', '', 94, 6, 24, 2, 'street'),
];

// Areas stamped before buildings are placed. Types match TILE in town.js.
export const AREAS = [
    { type: 'park', name: 'Sakura Park', jp: '桜公園', x: 35, y: 67, w: 15, h: 13 },
    { type: 'shrine', name: 'Inari Shrine', jp: '稲荷神社', x: 20, y: 8, w: 9, h: 6 },
    { type: 'station', name: 'Minato Station', jp: '港駅', x: 52, y: 50, w: 19, h: 10 },
    { type: 'plaza', name: 'Station plaza', x: 52, y: 60, w: 19, h: 1 },
    { type: 'fuel', name: 'Kōwa Fuel', jp: '幸和石油', x: 77, y: 67, w: 11, h: 8 },
    { type: 'parking', name: 'Coin parking', jp: 'コインパーキング', x: 52, y: 98, w: 7, h: 9 },
];

// Hand-placed businesses. The builder snaps each to the nearest lot that
// faces a road.
export const RESTAURANTS = [
    {
        name: 'Ramen Kaito', jp: 'らーめん海斗', sign: 'らーめん', near: [40, 59],
        colour: [255, 120, 60], awning: 'orange', items: ['Tonkotsu ramen', 'Gyoza ×6', 'Shoyu ramen', 'Chāshū-don'],
    },
    {
        name: 'Gyūdon Taishō', jp: '牛丼大将', sign: '牛丼', near: [82, 29],
        colour: [255, 170, 60], awning: 'orange', items: ['Gyūdon (large)', 'Gyūdon + egg', 'Curry gyūdon'],
    },
    {
        name: 'Sushi Hama', jp: '寿司はま', sign: '寿司', near: [98, 109],
        colour: [120, 210, 255], awning: 'green', items: ['Nigiri set', 'Maki platter', 'Chirashi bowl'],
    },
    {
        name: 'Curry Kitsune', jp: 'カレー狐', sign: 'カレー', near: [60, 38],
        colour: [255, 200, 70], awning: 'orange', items: ['Katsu curry', 'Beef curry', 'Curry udon'],
    },
    {
        name: 'Yakitori Tori-chan', jp: '焼鳥とりちゃん', sign: '焼鳥', near: [24, 92],
        colour: [255, 80, 70], awning: 'orange', lanterns: true, items: ['Yakitori ×10', 'Tsukune ×4', 'Karaage'],
    },
    {
        name: 'Okonomiyaki Hiro', jp: 'お好み焼ヒロ', sign: 'お好み焼', near: [114, 66],
        colour: [255, 150, 90], awning: 'green', lanterns: true, items: ['Okonomiyaki', 'Yakisoba', 'Modan-yaki'],
    },
];

export const KONBINI = [
    { name: 'Hoshi Mart', jp: 'ほしマート', sign: 'ほしマート', near: [36, 28] },
    { name: 'Hoshi Mart', jp: 'ほしマート', sign: 'ほしマート', near: [100, 66] },
    { name: 'Hoshi Mart', jp: 'ほしマート', sign: 'ほしマート', near: [12, 108] },
];

export const SHOP_SIGNS = ['居酒屋', 'スナック', 'BAR', '薬', 'カラオケ', '本', '花', 'クリーニング', 'パチンコ', '酒', '喫茶', '理容'];

// Districts (chō). Each is split into three chōme from west to east.
export const DISTRICTS = [
    { name: 'Sakura-chō', jp: '桜町', x: 0, y: 0, w: 50, h: 62 },
    { name: 'Hon-chō', jp: '本町', x: 50, y: 0, w: 78, h: 62 },
    { name: 'Minato-chō', jp: '港町', x: 0, y: 62, w: 72, h: 66 },
    { name: 'Kōwa-chō', jp: '幸和町', x: 72, y: 62, w: 56, h: 66 },
];

export const SURNAMES = [
    'Tanaka', 'Suzuki', 'Satō', 'Takahashi', 'Watanabe', 'Itō', 'Yamamoto', 'Nakamura', 'Kobayashi', 'Katō',
    'Yoshida', 'Yamada', 'Sasaki', 'Yamaguchi', 'Matsumoto', 'Inoue', 'Kimura', 'Hayashi', 'Shimizu', 'Mori',
    'Ikeda', 'Hashimoto', 'Ishikawa', 'Ogawa', 'Fujita', 'Okada', 'Gotō', 'Hasegawa', 'Murakami', 'Kondō',
];

// Player starts outside their apartment on Honchō-dōri, facing east.
export const START = { x: 12, y: 25, angle: 0 };
