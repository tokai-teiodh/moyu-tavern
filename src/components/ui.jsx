import { useEffect } from 'react';
import { X, CheckCircle2, AlertCircle, Info } from 'lucide-react';
import airuEmblem from '../assets/airu-emblem.svg';

export function Modal({ children, onClose, size = '', className = '' }) {
  useEffect(() => {
    const onKey = (e) => {
      if (e.key === 'Escape' && onClose) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="modal-overlay" onMouseDown={(e) => { if (e.target === e.currentTarget && onClose) onClose(); }}>
      <div className={'modal-panel ' + size + ' ' + className} role="dialog" aria-modal="true" onMouseDown={(e) => e.stopPropagation()}>
        {children}
      </div>
    </div>
  );
}

export function Avatar({ card, size = 40, className = '', circle = false }) {
  const theme = card?.theme || { from: '#3a1b23', to: '#7c2c36', ink: '#fff6ee' };
  const glyph = card?.glyph || (card?.name ? card.name.slice(0, 1) : '墨');
  const isAiru = Boolean(card && (card.id === 'card_airu' || String(card.name || '').includes('爱如往昔')));
  const src = card?.avatar || (isAiru ? airuEmblem : '');
  return (
    <div
      className={'avatar ' + (src ? 'has-image ' : '') + className}
      style={{
        width: size,
        height: size,
        background: 'linear-gradient(145deg, ' + theme.from + ', ' + theme.to + ')',
        color: theme.ink,
        borderRadius: circle ? '50%' : Math.max(10, Math.round(size * 0.28)),
        fontSize: Math.round(size * 0.46),
      }}
      aria-hidden="true"
    >
      {src ? <img className="avatar-img" src={src} alt="" draggable="false" /> : <>
        <span className="avatar-ring" />
        <span className="avatar-glyph">{glyph}</span>
      </>}
    </div>
  );
}

export function Switch({ checked, onChange, label, disabled = false }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={'switch ' + (checked ? 'is-on' : '')}
      onClick={() => onChange(!checked)}
    >
      <span className="switch-knob" />
    </button>
  );
}

export function Toast({ toast }) {
  if (!toast) return null;
  const Icon = toast.type === 'error' ? AlertCircle : toast.type === 'info' ? Info : CheckCircle2;
  return (
    <div className={'toast ' + (toast.type || 'success')} role="status">
      <Icon size={16} />
      <span>{toast.message}</span>
    </div>
  );
}

export function ConfirmModal({ confirm, onClose }) {
  if (!confirm) return null;
  const handleConfirm = async () => {
    try {
      await confirm.onConfirm();
    } finally {
      onClose();
    }
  };
  return (
    <Modal onClose={onClose} size="modal-sm">
      <div className="modal-head">
        <div>
          <div className="eyebrow">请确认</div>
          <h2>{confirm.title || '确认操作'}</h2>
        </div>
        <button className="icon-btn" onClick={onClose} aria-label="关闭"><X size={18} /></button>
      </div>
      <div className="modal-body">
        <p className="confirm-text">{confirm.message}</p>
      </div>
      <div className="modal-foot">
        <button className="btn btn-ghost" onClick={onClose}>取消</button>
        <button className={'btn ' + (confirm.danger ? 'btn-danger' : 'btn-primary')} onClick={handleConfirm}>{confirm.confirmLabel || '确认'}</button>
      </div>
    </Modal>
  );
}

export function EmptyBlock({ icon, title, text, action }) {
  return (
    <div className="empty-block">
      {icon ? <div className="empty-icon">{icon}</div> : null}
      <h3>{title}</h3>
      {text ? <p>{text}</p> : null}
      {action}
    </div>
  );
}
