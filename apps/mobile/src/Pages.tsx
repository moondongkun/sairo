import { useState, type ReactNode } from 'react';
import { cat, type Pose } from './cat';
import { Icon } from './Icon';
import { clearRecent, loadRecent, type Settings } from './saved';

/** 쏙이가 함께 나오는 안내 */
export function Note({ pose, role, children }: { pose: Pose; role?: string; children: ReactNode }) {
  return <div className="note-cat"><span className="cat" dangerouslySetInnerHTML={{ __html: cat(pose) }} /><p className="message" role={role}>{children}</p></div>;
}

/** 화면을 다 쓰는 안내와 설정 */
function Page({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="page" aria-label={title}>
      <div className="bar">
        <h1>{title}</h1>
        <button autoFocus className="round" aria-label="닫기" onClick={() => history.back()}><Icon name="close" /></button>
      </div>
      <div className="scroll">{children}</div>
    </section>
  );
}

/** 두 기준이 어떻게 다른지 두 사람의 예로 보여준다. */
const EXAMPLE = [
  { name: '공평하게', text: '가장 오래 걸리는 사람의 시간을 줄여요. 한 사람만 멀리 오는 일이 적어요.', minutes: [25, 25] },
  { name: '빠르게', text: '모두의 이동시간을 합쳐서 줄여요. 전체로는 빠르지만 한 사람은 더 걸릴 수 있어요.', minutes: [10, 30] },
];

export function Help() {
  return (
    <Page title="추천 기준">
      {EXAMPLE.map(({ name, text, minutes }) => (
        <section className="group card" key={name}>
          <h2>{name}</h2>
          <p>{text}</p>
          <div className="example" role="img" aria-label={`예: 두 사람이 ${minutes[0]}분과 ${minutes[1]}분`}>
            {minutes.map((m, i) => <span key={i}><i style={{ width: `${(m / 30) * 100}%` }} /><b>{m}분</b></span>)}
          </div>
        </section>
      ))}
      <section className="group card">
        <h2>놀거리</h2>
        <p>만나서 함께 갈 만한 곳이에요. 밥집, 카페, 술집, 옷과 화장품 가게를 봐요.</p>
        <p>가운데여도 할 것이 없으면 만나기 아쉬우니까, 놀거리가 많은 곳을 먼저 추천해요. 놀거리가 가장 적은 곳은 모두가 15분 더 걸리는 것으로 쳐서 뒤로 보내요.</p>
        <p className="note">서울은 저녁과 주말의 카드 결제 건수로 재요. 다른 지역은 지도에 등록된 음식점 수로 짐작해서 덜 정확해요.</p>
      </section>
      <p className="note">이동시간은 평일 낮 평균으로 추정한 값이에요. 실시간 교통은 반영하지 않아요.</p>
      <section className="group card">
        <h2>열차와 시외버스</h2>
        <p>KTX, SRT, ITX, 무궁화호가 서는 역과 걸리는 시간은 평균으로 짐작했어요. 시외버스는 자료가 있는 강원, 광양 노선과 서울에서 큰 도시로 가는 고속버스만 있어요.</p>
        <p className="note">출발 시각과 남은 자리는 예매 앱에서 확인해 주세요.</p>
      </section>
    </Page>
  );
}

function Switch({ label, detail, checked, change }: { label: string; detail: string; checked: boolean; change: (on: boolean) => void }) {
  return (
    <label className="switch">
      <span>{label}<small>{detail}</small></span>
      <input type="checkbox" role="switch" aria-label={label} checked={checked} onChange={(e) => change(e.target.checked)} />
    </label>
  );
}

export function SettingsPage({ settings, change, help }: { settings: Settings; change: (s: Settings) => void; help: () => void }) {
  const [recent, setRecent] = useState(() => loadRecent().length);
  return (
    <Page title="설정">
      <h2 className="section">추천</h2>
      <div className="group">
        <Switch label="놀거리 많은 곳 먼저" detail="끄면 이동시간만 보고 추천해요." checked={settings.lively} change={(lively) => change({ ...settings, lively })} />
        <Switch label="네이버 리뷰 버튼" detail="추천 장소의 맛집 리뷰를 네이버 지도에서 열어요." checked={settings.reviews} change={(reviews) => change({ ...settings, reviews })} />
        <button className="link" onClick={help}>추천 기준 알아보기<Icon name="next" /></button>
      </div>
      <h2 className="section">지도</h2>
      <div className="group">
        <Switch label="지하철 노선" detail="지도 위에 노선을 색으로 그려요." checked={settings.rails} change={(rails) => change({ ...settings, rails })} />
      </div>
      <h2 className="section">화면</h2>
      <fieldset className="segments" aria-label="테마">
        {([['system', '기기 설정'], ['light', '밝게'], ['dark', '어둡게']] as const).map(([value, label]) => (
          <label key={value}><input type="radio" name="theme" checked={settings.theme === value} onChange={() => change({ ...settings, theme: value })} /><span>{label}</span></label>
        ))}
      </fieldset>
      <div className="group">
        <Switch label="고대비" detail="글자와 지도를 더 또렷하게 하고, 사람마다 번호를 붙여요." checked={settings.contrast} change={(contrast) => change({ ...settings, contrast })} />
      </div>
      <h2 className="section">내 정보</h2>
      <div className="group">
        <button className="link" disabled={!recent} onClick={() => { clearRecent(); setRecent(0); }}>{recent ? '최근 검색 지우기' : '최근 검색이 없어요'}</button>
      </div>
      <p className="note">출발지, 저장한 장소, 최근 검색은 이 기기에만 있어요. 네이버 지도나 카카오맵을 열 때만 고른 장소와 길이 그쪽으로 전해져요.</p>
      <p className="note">지도와 가게 정보는 OpenStreetMap, 놀거리는 서울시 상권분석서비스, 주소는 소상공인시장진흥공단 상가정보와 한국승강기안전공단 건물 좌표, 한국부동산원 공동주택 단지 식별정보, 전국CCTV표준데이터, 주차장은 전국주차장정보표준데이터로 만들었어요.</p>
    </Page>
  );
}
