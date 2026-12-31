import { useState } from 'react';
import { links, defaults, type Target, type Tool, type Effect } from './cabin';

const names: Record<Exclude<Target, 'door'>, string> = {
  house: 'บ้าน',
  lake: 'น้ำตก',
  crate: 'หีบหน้าเกาะ',
  monitor: 'คอมพิวเตอร์',
  desk: 'โต๊ะ',
  shelf: 'ชั้นหนังสือ',
  atlas: 'แผนที่',
  chest: 'หีบในบ้าน',
  lamp: 'โคมไฟ',
  panel: 'แป้นพิมพ์',
  plant: 'ต้นไม้',
  bed: 'เตียง',
};
const labels: Record<Tool, string> = {
  servers: 'Server Control',
  mods: 'Mods & Plugins',
  worlds: 'Worlds',
  players: 'Players',
  settings: 'Settings',
  launchers: 'Profiles',
  system: 'Dashboard',
  plugins: 'Plugins',
  'popular-mods': 'Popular Mods',
  console: 'Console',
  'create-server': 'Create Server',
  monitoring: 'Monitoring',
  backups: 'Backups',
  resourcepacks: 'Resource Packs',
};
const effects: Record<Effect, string> = {
  bob: 'ลอย',
  slide: 'เลื่อน',
  lift: 'ยกขึ้น',
  pulse: 'เรืองแสง',
  none: 'ปิด',
};
const storage = 'msm-cabin-links-v1';
const ids = Object.keys(names) as (keyof typeof names)[];
function assign(id: keyof typeof names, page: Tool, effect: Effect) {
  if (Object.hasOwn(labels, page) && Object.hasOwn(effects, effect))
    links[id] = { page, effect, title: labels[page] };
}
try {
  const saved = JSON.parse(localStorage.getItem(storage) ?? '{}');
  ids.forEach((id) => {
    if (saved?.[id]) assign(id, saved[id].page, saved[id].effect);
  });
} catch {
  /* Ignore obsolete preferences. */
}

export function ObjectSettings() {
  const [, update] = useState(0);
  const [error, setError] = useState('');
  function save() {
    try {
      localStorage.setItem(storage, JSON.stringify(links));
      setError('');
    } catch {
      setError('บันทึกไม่ได้ การเปลี่ยนแปลงจะใช้ได้จนกว่าจะปิดแอป');
    }
    update((i) => i + 1);
  }
  return (
    <details className="card bindings">
      <summary>ตั้งค่าการคลิกและแอนิเมชันของสิ่งของ 3D</summary>
      <p className="card-sub">เลือกหน้าต่างและเอฟเฟกต์สำหรับแต่ละจุด เปลี่ยนแล้วใช้ได้ทันที ประตูใช้เข้าและออกบ้านเสมอ</p>
      {ids.map((id) => {
        const item = links[id];
        return (
          <div key={id}>
            <b>{names[id]}</b>
            <select
              aria-label={'คลิก' + names[id]}
              value={item.page!}
              onChange={(e) => {
                assign(id, e.target.value as Tool, item.effect as Effect);
                save();
              }}
            >
              {Object.entries(labels).map(([val, text]) => (
                <option key={val} value={val}>
                  {text}
                </option>
              ))}
            </select>
            <select
              aria-label={'เอฟเฟกต์' + names[id]}
              value={item.effect}
              onChange={(e) => {
                assign(id, item.page!, e.target.value as Effect);
                save();
              }}
            >
              {Object.entries(effects).map(([val, text]) => (
                <option key={val} value={val}>
                  {text}
                </option>
              ))}
            </select>
          </div>
        );
      })}
      {error && <p role="alert">{error}</p>}
      <button
        className="btn"
        onClick={() => {
          Object.assign(links, defaults);
          save();
        }}
      >
        คืนค่าจุดโต้ตอบเดิม
      </button>
    </details>
  );
}
