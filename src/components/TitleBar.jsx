import { Minus, Square, X } from 'lucide-react';
import { windowControls, isDesktop, isAndroid } from '../lib/bridge.js';
import brandStar from '../assets/brand-star.png';

export default function TitleBar({ saveStatus = 'saved' }) {
  const wc = windowControls();
  return (
    <header className="titlebar">
      <div className="titlebar-left">
        <span className="titlebar-mark"><img src={brandStar} alt="" draggable="false" /></span>
        <span className="titlebar-name">墨语</span>
      </div>
      <div className="titlebar-right">
        <span className={'save-state ' + saveStatus}>
          <span className="save-dot" />
          {saveStatus === 'saving' ? '正在写入…' : saveStatus === 'error' ? '写入失败' : '已保存到本地'}
        </span>
        {isDesktop && !isAndroid ? (
          <div className="window-buttons">
            <button className="win-btn" onClick={() => wc.minimize()} aria-label="最小化"><Minus size={15} /></button>
            <button className="win-btn" onClick={() => wc.toggleMaximize()} aria-label="最大化"><Square size={12} /></button>
            <button className="win-btn win-close" onClick={() => wc.close()} aria-label="关闭"><X size={16} /></button>
          </div>
        ) : null}
      </div>
    </header>
  );
}
