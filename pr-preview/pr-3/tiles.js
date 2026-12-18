// Coordinates in Kenney's Roguelike Modern City sheet (16px tiles, 1px margin).

export const SHEET_STEP = 17;

export const TILES = {
    asphalt: [11, 19],
    pavement: [[0, 20], [1, 20], [0, 19], [1, 19]],
    pavementLight: [[6, 20], [7, 20], [6, 19]],
    pavementSand: [[3, 20], [4, 20]],
    concrete: [2, 24],
    concreteDark: [3, 24],
    grass: [[0, 24], [1, 24]],
    gravel: [8, 24],
    sand: [6, 24],
    trees: { green: [31, 13], dark: [33, 13], autumn: [32, 13] },
    awning: {
        green: [[24, 12], [25, 12], [26, 12]],
        orange: [[27, 12], [28, 12], [30, 12]],
    },
    produce: [[10, 18], [11, 18], [12, 18]],
    cone: [14, 18],
    parking: [13, 24],
    roofSigns: [[31, 4], [32, 4], [33, 4], [34, 4], [35, 4], [36, 4]],
};

// Roof nine-slice. Each material is an 8-column block; pieces are named by
// which edges they have (Top, Right, Bottom, Left).
export const ROOF_MATERIALS = { brick: 0, dark: 8, light: 16, sand: 24 };

const ROOF_PIECES = {
    TL: [0, 0], TR: [1, 0], T: [2, 0], L: [3, 0],
    BL: [0, 1], RB: [1, 1], B: [2, 1], R: [3, 1],
    '': [5, 0],
    TRL: [0, 2], TBL: [1, 2], TB: [2, 2], TRB: [3, 2],
    RBL: [0, 3], TRBL: [1, 3], RL: [3, 3],
};

export function roofTile(material, top, right, bottom, left) {
    const key = (top ? 'T' : '') + (right ? 'R' : '') + (bottom ? 'B' : '') + (left ? 'L' : '');
    const [c, r] = ROOF_PIECES[key];

    return [ROOF_MATERIALS[material] + c, r];
}

export function roofVent(material) {
    return material === 'brick' || material === 'dark' ? [ROOF_MATERIALS[material] + 6, 1] : null;
}

export function loadImage(src) {
    return new Promise((resolve, reject) => {
        const image = new Image();
        image.onload = () => resolve(image);
        image.onerror = reject;
        image.src = src;
    });
}

export function drawTile(ctx, sheet, [column, row], x, y) {
    ctx.drawImage(sheet, column * SHEET_STEP, row * SHEET_STEP, 16, 16, x, y, 16, 16);
}
