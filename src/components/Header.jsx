import Navigation from './Navigation';

function Header({ user, onLogout }) {
  const safeRole =
    typeof user?.role === 'string' && user.role ? user.role : 'student';
  const isAdmin = safeRole === 'admin';

  return (
    <header id="top">
      <div className="logo">
        <a href="#top" className="logo-link">
          Accessible Learning
        </a>
      </div>

      <Navigation />

      <div className="header-auth">
        {user ? (
          <>
            <span className="header-user-label">
              {user.username}
              <span
                className={`role-badge ${
                  isAdmin ? 'role-badge--admin' : 'role-badge--student'
                }`}
              >
                {safeRole.toUpperCase()}
              </span>
            </span>
            <button
              type="button"
              className="header-logout-btn"
              onClick={onLogout}
            >
              Logout
            </button>
          </>
        ) : (
          <a href="#auth-section" className="header-login-link">
            Sign In
          </a>
        )}
      </div>
    </header>
  );
}

export default Header;
