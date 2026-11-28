// Web Worker cho máy chơi cờ: máy "nghĩ" ở luồng riêng nên giao diện không bị đơ.
import { think } from './engine.js';

self.onmessage = (e) => {
  const { id, ...job } = e.data || {};
  try {
    self.postMessage({ id, move: think(job) });
  } catch (err) {
    self.postMessage({ id, error: String(err?.message || err) });
  }
};
