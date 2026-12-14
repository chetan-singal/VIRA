import { Link, useLocation, useNavigate } from 'react-router-dom';
import Icon from '../components/ui/Icon';
import { cx } from '../lib/cx';
import { isActive, MENU } from '../lib/menu';
import { useAppState } from '../state/AppState';
import { useLeaveRequest } from '../state/LeaveGuard';

function NavEntry({ item, pathname, onExit }) {
  const requestLeave = useLeaveRequest();
  const navigate = useNavigate();
  const content = (
    <>
      <Icon name={item.icon} size={18} />
      <span>{item.label}</span>
    </>
  );
  if (item.action === 'exit') {
    return (
      <button type="button" className="nav-item" onClick={() => requestLeave(onExit)}>
        {content}
      </button>
    );
  }
  const active = isActive(item, pathname);

  // With nothing unsaved the link works as usual. With unsaved work the click is held back, the question is asked,
  // and the page opens only if the user chooses Leave.
  function followLink(event) {
    let waiting = false;
    let proceededAtOnce = false;
    requestLeave(() => {
      if (waiting) navigate(item.path);
      else proceededAtOnce = true;
    });
    if (!proceededAtOnce) {
      waiting = true;
      event.preventDefault();
    }
  }

  return (
    <Link to={item.path} className={cx('nav-item', active && 'active')} aria-current={active ? 'page' : undefined} onClick={followLink}>
      {content}
    </Link>
  );
}

/** The 12-item main menu (SRS §3), identical on every screen. Settings and Exit sit at the bottom. */
export default function Sidebar({ onExit }) {
  const { pathname } = useLocation();
  const { shop } = useAppState();
  const top = MENU.filter((m) => m.placement !== 'bottom');
  const bottom = MENU.filter((m) => m.placement === 'bottom');

  return (
    <aside className="sidebar" aria-label="Main menu">
      <div className="sidebar-brand">
        <div className="brand-mark" aria-hidden="true">V</div>
        <div className="brand-text">
          <div className="brand-name truncate">{shop?.shopName ?? 'VIRA'}</div>
          <div className="brand-sub">VIRA · Billing</div>
        </div>
      </div>
      <nav className="sidebar-nav" aria-label="Pages">
        <ul>
          {top.map((item) => (
            <li key={item.key}><NavEntry item={item} pathname={pathname} onExit={onExit} /></li>
          ))}
        </ul>
      </nav>
      <div className="sidebar-bottom">
        <ul>
          {bottom.map((item) => (
            <li key={item.key}><NavEntry item={item} pathname={pathname} onExit={onExit} /></li>
          ))}
        </ul>
      </div>
    </aside>
  );
}
