// 网址参数集中在这里解析，其他模块只读 PARAMS（参数说明见 README 的“网址参数”）
//   ?season=winter  ?time=dusk  ?speed=60  ?weather=rain  ?style=painterly
//   ?spawn=-84,40   ?off=fx,meadow  ?stats
const q = new URLSearchParams(typeof location === 'undefined' ? '' : location.search);

const num = (v) => (v != null && Number.isFinite(parseFloat(v)) ? parseFloat(v) : null);
const spawn = (q.get('spawn') || '').split(',').map(Number);

export const PARAMS = {
  season: q.get('season'),                  // 初始季节
  time: q.get('time'),                      // 初始时刻（数字或别名，由 timeOfDay.js 解释）
  speed: num(q.get('speed')),               // 初始时间流速
  weather: q.get('weather'),                // 初始天气
  style: q.get('style'),                    // 初始画风
  spawn: spawn.length === 2 && spawn.every(Number.isFinite) ? spawn : [0, 0],   // 出生位置 x,z
  off: new Set((q.get('off') || '').split(',').filter(Boolean)),               // 关闭的图层
  stats: q.has('stats'),                    // 显示性能面板
};

// 某个图层是否被 ?off 关掉了
export const isOff = (layer) => PARAMS.off.has(layer);
