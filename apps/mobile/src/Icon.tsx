/** 선 굵기를 맞춘 24칸 아이콘. 뜻은 옆의 글자나 aria-label이 전한다. */
const PATHS = {
  transit: 'M7 3.5h10a2 2 0 0 1 2 2v9a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 14.5v-9a2 2 0 0 1 2-2ZM5 10.5h14M8.5 13.8h.01M15.5 13.8h.01M8 17l-2 3.5M16 17l2 3.5',
  car: 'M4 16.5v-4l2-5.5a2 2 0 0 1 1.9-1.3h8.2A2 2 0 0 1 18 7l2 5.5v4ZM4.3 12h15.4M7.5 14.3h.01M16.5 14.3h.01M6 16.5V19M18 16.5V19',
  plus: 'M12 5.5v13M5.5 12h13',
  minus: 'M7 12h10M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18Z',
  here: 'M20 4 4 11l7 2 2 7Z',
  pin: 'M12 21s-6.5-5.8-6.5-11a6.5 6.5 0 0 1 13 0c0 5.2-6.5 11-6.5 11ZM12 12.3a2.3 2.3 0 1 0 0-4.6 2.3 2.3 0 0 0 0 4.6Z',
  zoom: 'M10.5 17a6.5 6.5 0 1 0 0-13 6.5 6.5 0 0 0 0 13ZM15.3 15.3 20 20M10.5 8v5M8 10.5h5',
  route: 'M6 20a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM18 8a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM8 18h7.5a3 3 0 0 0 0-6h-7a3 3 0 0 1 0-6H16',
};

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return <svg className="icon" viewBox="0 0 24 24" aria-hidden="true"><path d={PATHS[name]} /></svg>;
}
