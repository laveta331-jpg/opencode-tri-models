// Resolve the locale once per window so commands, settings and helper results agree.
module.exports = function language(ctx) {
  const locale = ctx.GetService('App').Locale?.() || 'zh';
  const english = !/^zh(?:$|[-_])/i.test(locale);
  return (zh, en) => english ? en : zh;
};
