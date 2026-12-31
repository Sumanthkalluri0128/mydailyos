// One coach message a day (flag "daily-message"). Pure rules, no database: which message, and whether it is done.
// Priority: a plan change to approve or just made, then training, then logging, then steady.
// The choice is stored once a day (CoachState.dailyMessage) and never replaced; only its "done" state moves.
const { nextAction } = require('./coachSync');

function chooseMessage({ today, decision = null, autoUndo = null, trainingDay = false, loggedFood = false }) {
  if (decision && decision.apply && !decision.applied) {
    return { date: today, kind: 'plan', mode: 'pending', decisionId: decision.id, action: decision.action, headline: decision.headline, apply: decision.apply };
  }
  if (autoUndo && autoUndo.date === today) {
    return { date: today, kind: 'plan', mode: 'made', action: autoUndo.action, change: autoUndo.change || '', auto: !!autoUndo.auto };
  }
  const a = nextAction({ checkedIn: true, gym: trainingDay ? { kind: 'train', text: '' } : null, loggedFood });
  return { date: today, kind: a.kind, title: a.title, detail: a.detail };
}

/** -> { done, how, canUndo }. how: 'approved' | 'seen' | 'undone' | 'expired' | 'trained' | 'logged' | '' */
function messageStatus(msg, { decision = null, autoUndo = null, changelog = [], trained = false, loggedFood = false } = {}) {
  const mine = !!autoUndo && autoUndo.action === msg.action && autoUndo.date >= msg.date;
  const undone = !!(changelog && changelog[0] && changelog[0].undone && changelog[0].action === msg.action && String(changelog[0].date) >= msg.date);
  const out = (how, canUndo = false) => ({ done: !!how, how, canUndo });
  if (msg.kind === 'plan') {
    if (msg.how === 'undone' || undone) return out('undone');
    const same = !!decision && decision.id === msg.decisionId;
    if (msg.mode === 'pending') {
      if (mine || (same && decision.applied)) return out('approved', mine);
      if (msg.done) return out(msg.how);
      return same && decision.apply ? { done: false, how: '', canUndo: false } : out('expired');
    }
    return msg.done ? out(msg.how, mine) : { done: false, how: '', canUndo: mine };
  }
  if (msg.done) return out(msg.how);
  if (msg.kind === 'train' && trained) return out('trained');
  if (msg.kind === 'log' && loggedFood) return out('logged');
  return { done: false, how: '', canUndo: false };
}

module.exports = { FLAG: 'daily-message', chooseMessage, messageStatus };
