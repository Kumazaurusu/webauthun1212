// middleware/auth.js

export function authOnly(req, res, next) {
    if (req.session.userId) return next();
    return res.redirect("/login.html");
}
  
export function adminOnly(req, res, next) {
  if (!req.session.userId) return res.redirect('/login.html');
  if (req.session.role !== 'admin') {
    req.session.destroy(() => res.redirect('/login.html'));
    return;
  }
  next();
}

//先生専用（これを追加）
export function teacherOnly(req, res, next) {
  if (!req.session.userId) return res.redirect('/login.html');
  if (req.session.role !== 'teacher') {
    req.session.destroy(() => res.redirect('/login.html'));
    return;
  }
  next();
}
  
export function apiOnly(req, res, next) {
  // 生体認証 API はセッション前提ではなく、常に動く必要あり
  next();
}  