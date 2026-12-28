/** 마스코트 쏙이. 모두의 가운데에 먼저 와서 기다리는 흰 고양이로, 좁은 틈이면 어디든 들어간다. 앱 아이콘도 이 그림으로 만든다. */
export type Pose = 'peek' | 'glad' | 'wait' | 'look' | 'found' | 'lost' | 'nap';

export const FUR = '#ffffff', LINE = '#37353a', SHADE = '#ebe7ee', PINK = '#ff9aa8';

const HEAD = 'M-60 8C-60 -8 -57 -24 -55 -50C-54 -61 -46 -63 -38 -56L-21 -41C-8 -45 8 -45 21 -41L38 -56C46 -63 54 -61 55 -50C57 -24 60 -8 60 8C60 37 34 48 0 48C-34 48 -60 37 -60 8Z';
const EARS = 'M-48 -32L-46 -49L-33 -38ZM48 -32L46 -49L33 -38Z';
/** 이마의 핀 무늬 */
const MARK = 'M0 -13C-7 -21 -11 -26 -11 -32A11 11 0 0 1 11 -32C11 -26 7 -21 0 -13Z';
const line = (d: string, width = 5) => `<path d="${d}" fill="none" stroke="${LINE}" stroke-width="${width}" stroke-linecap="round" stroke-linejoin="round"/>`;
const shape = (d: string, fill = FUR) => `<path d="${d}" fill="${fill}" stroke="${LINE}" stroke-width="5" stroke-linejoin="round" stroke-linecap="round"/>`;

type Eyes = 'open' | 'side' | 'smile' | 'shut' | 'wide';
const eye = (x: number, look: number, r = 7.5) => `<ellipse cx="${x}" cy="9" rx="${r}" ry="${r + 1.5}" fill="${LINE}"/><circle cx="${x + 2.5 + look}" cy="5.5" r="2.8" fill="#fff"/>`;
const EYES: Record<Eyes, string> = {
  open: eye(-26, 0) + eye(26, 0),
  side: eye(-22, 1) + eye(31, 1),
  wide: eye(-26, 0, 9) + eye(26, 0, 9),
  smile: line('M-34 12Q-26 1 -18 12M18 12Q26 1 34 12'),
  shut: line('M-34 8Q-26 16 -18 8M18 8Q26 16 34 8'),
};

/** 얼굴. 0,0이 가운데이고 너비는 120이다. accent는 이마 무늬의 색이다. */
export const head = (eyes: Eyes, accent: string, mouth = 'M-9 23Q-4.500 28 0 22.500Q4.500 28 9 23') =>
  `${shape(HEAD)}<path d="${EARS}" fill="${PINK}"/><path d="${MARK}" fill="${accent}"/><circle cy="-32" r="4" fill="#fff"/>${EYES[eyes]}`
  + `<ellipse cx="-41" cy="23" rx="8" ry="5" fill="${PINK}" opacity=".55"/><ellipse cx="41" cy="23" rx="8" ry="5" fill="${PINK}" opacity=".55"/>`
  + `<path d="M-4.500 17H4.500L0 21.500Z" fill="${LINE}" stroke="${LINE}" stroke-width="2" stroke-linejoin="round"/>${line(mouth, 3.5)}`;
const at = (x: number, y: number, inner: string, turn = 0, size = 1) => `<g transform="translate(${x} ${y}) rotate(${turn}) scale(${size})">${inner}</g>`;
/** 가장자리를 잡은 앞발 */
export const paw = (x: number, y: number, turn = 0) => at(x, y, shape('M-13 8V-3A13 13 0 0 1 13 -3V8A13 9 0 0 1 -13 8Z') + line('M-4.500 9V14M4.500 9V14', 3), turn);

/** 틈 사이로 보이는 몸 */
export const neck = (bottom: number) => shape(`M-31 ${bottom}V30H31V${bottom}Z`);

export const ACCENT = '#f0443a';

/** 자세마다의 그림. 160×160 안에 그린다. */
const DRAW: Record<Pose, (accent: string) => string> = {
  // 이름표 위로 고개만 내민다. 아래쪽은 이름표에 가려진다.
  peek: (a) => at(80, 104, head('open', a)) + paw(46, 150) + paw(114, 150),
  // 모두의 출발지가 정해지면 웃는다.
  glad: (a) => at(80, 104, head('smile', a, 'M-9 22Q0 36 9 22Z')) + paw(46, 150) + paw(114, 150),
  wait: (a) => shape('M116 142C142 146 152 128 144 112C140 104 131 107 133 115C136 126 128 130 114 128') + `<path d="M144 112C140 104 131 107 133 115L135 121L146 120Z" fill="${a}"/>`
    + shape('M50 150C38 120 46 92 80 92C114 92 122 120 110 150Q80 156 50 150Z') + paw(67, 142) + paw(93, 142) + at(80, 66, head('open', a)),
  look: (a) => shape('M44 142C18 142 10 122 18 106C22 98 31 102 28 110C25 120 32 128 46 126') + `<path d="M18 106C22 98 31 102 28 110L26 117L15 115Z" fill="${a}"/>`
    + shape('M50 150C38 120 46 92 80 92C114 92 122 120 110 150Q80 156 50 150Z') + paw(67, 142) + paw(93, 142) + at(82, 70, head('side', a), 10, 0.96),
  found: (a) => shape('M112 138C140 134 148 112 138 98C132 91 124 97 128 104C133 114 126 122 110 122') + `<path d="M138 98C132 91 124 97 128 104L130 111L142 107Z" fill="${a}"/>`
    + shape('M50 150C40 122 48 94 80 94C112 94 120 122 110 150Q80 156 50 150Z') + at(80, 70, head('smile', a, 'M-9 22Q0 36 9 22Z')) + paw(24, 100, -28) + paw(136, 100, 28),
  lost: (a) => shape('M28 150C16 120 40 104 80 104C120 104 144 120 132 150Q80 157 28 150Z') + at(76, 88, head('wide', a, 'M-7 27Q0 21 7 27'), -9) + `<path d="M133 34C133 22 151 22 151 34C151 43 142 42 142 51" fill="none" stroke="${a}" stroke-width="7" stroke-linecap="round"/><circle cx="142" cy="63" r="4.500" fill="${a}"/>`,
  nap: (a) => shape('M14 132C10 100 44 84 88 84C134 84 156 104 150 132C146 152 20 154 14 132Z') + at(58, 100, head('shut', a), -6, 0.86)
    + shape('M150 126C152 152 112 155 70 151C60 149 62 136 72 137C106 141 128 138 132 122') + `<path d="M70 151C60 149 62 136 72 137L84 138L82 152Z" fill="${a}"/>`,
};

export const cat = (pose: Pose, accent = ACCENT) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 160" aria-hidden="true">${DRAW[pose](accent)}</svg>`;

export const WALLS = ['#a5ead8', '#74d6bf', '#2a8f7b'] as const;
/** 앱 아이콘. 왼쪽과 오른쪽 벽 사이로 쏙 나온 고양이. 1024×1024 밖까지 그려 어떤 모양으로 잘라도 빈 곳이 없다. */
export const WALL = `<rect x="-400" y="-400" width="912" height="1824" fill="${WALLS[0]}"/><rect x="512" y="-400" width="912" height="1824" fill="${WALLS[1]}"/><rect x="350" y="-400" width="324" height="1824" fill="${WALLS[2]}"/>`;
export const SQUEEZED = at(512, 520, neck(180) + at(0, -2, head('open', ACCENT)) + paw(-41, 56) + paw(41, 56), 0, 5.4);
