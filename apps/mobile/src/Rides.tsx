import { Fragment } from 'react';
import { inkOn, known, lineColor, lineName } from './lines';

/** 노선 이름을 노선 색 이름표로 보여준다. 버스처럼 색이 정해지지 않은 것은 글자로 둔다. */
export function LineTag({ line }: { line: string }) {
  if (!known(line)) return <span className="ride">{line}</span>;
  const color = lineColor(line);
  return <span className="ride line" style={{ background: color, color: inkOn(color), borderColor: color }}>{lineName(line)}</span>;
}
export const Rides = ({ rides }: { rides: string[] }) => <>{rides.map((r, i) => <Fragment key={i}>{i > 0 && <span className="then" aria-label="다음"> → </span>}<LineTag line={r} /></Fragment>)}</>;
