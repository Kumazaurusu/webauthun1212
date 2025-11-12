// middleware/auth.js
export function authMiddleware(req, res, next) {
    if (req.session.userId) return next();
    res.redirect('/login.html');
}
  
export function adminOnly(req, res, next) {
    if (!req.session.userId || req.session.role !== 'admin') {
        console.warn(`⚠️ 不正アクセス: ${req.session.userName || '未ログイン'} (${req.session.role || 'unknown'})`);
        req.session.destroy(() => res.redirect('/login.html'));
    } else {
        next();
    }
}  