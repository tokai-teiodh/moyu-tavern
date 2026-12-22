import brandStar from '../assets/brand-star.png';

export default function BootScreen({ phase = 'loading' }) {
  return (
    <div className={'boot-screen ' + (phase === 'expanding' ? 'is-expanding' : '')}>
      <div className="boot-base" aria-hidden="true" />
      <div className="boot-stage">
        <img className="boot-icon" src={brandStar} alt="" draggable="false" />
      </div>
    </div>
  );
}
