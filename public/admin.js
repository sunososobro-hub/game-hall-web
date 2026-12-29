const byId = (id) => document.getElementById(id);
const STATUS = { pending_review: '待審核', listed: '已上架', delisted: '檢查不過', taken_down: '已下架' };

async function call(path, body) {
  const response = await fetch(path, body === undefined ? {} : { method: 'POST', body: JSON.stringify(body) });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || '發生錯誤'), { status: response.status });
  return data;
}

function button(label, path) {
  const element = document.createElement('button');
  element.textContent = label;
  element.addEventListener('click', async () => {
    try {
      await call(path, {});
      await load();
    } catch (error) {
      byId('message').textContent = error.message;
    }
  });
  return element;
}

function row(text, url, buttons) {
  const item = document.createElement('li');
  const line = document.createElement('p');
  line.textContent = text;
  item.append(line);
  if (url) {
    const link = Object.assign(document.createElement('a'), { href: url, textContent: url, target: '_blank', rel: 'noopener noreferrer' });
    item.append(link, document.createElement('br'));
  }
  item.append(...buttons);
  return item;
}

async function load() {
  try {
    const data = await call('/admin/overview');
    byId('login').hidden = true;
    byId('panel').hidden = false;
    byId('message').textContent = '';
    byId('reports').replaceChildren(...data.reports.map((r) => row(`${r.title}｜${r.reason}｜${r.detail}`, null, [
      button('下架遊戲', `/admin/games/${r.game_id}/takedown`),
      button('結案', `/admin/reports/${r.id}/resolve`),
    ])));
    byId('games').replaceChildren(...data.games.map((g) => {
      const buttons = [];
      if (g.status === 'pending_review') buttons.push(button('核准上架', `/admin/games/${g.id}/approve`));
      if (g.status === 'taken_down') buttons.push(button('恢復', `/admin/games/${g.id}/restore`));
      else buttons.push(button('下架', `/admin/games/${g.id}/takedown`));
      return row(`[${STATUS[g.status]}] ${g.title}（${g.category}・${g.age}）${g.summary}`, g.url, buttons);
    }));
  } catch (error) {
    byId('login').hidden = false;
    byId('panel').hidden = true;
    if (error.status !== 401) byId('message').textContent = error.message;
  }
}

byId('add').addEventListener('submit', async (event) => {
  event.preventDefault();
  const form = event.target;
  byId('message').textContent = '上架中…';
  try {
    const response = await fetch('/admin/games', { method: 'POST', body: new FormData(form) });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || '發生錯誤');
    form.reset();
    await load();
    byId('message').textContent = '上架好了';
  } catch (error) {
    byId('message').textContent = error.message;
  }
});

byId('login').addEventListener('submit', async (event) => {
  event.preventDefault();
  try {
    await call('/admin/login', { password: event.target.password.value });
    event.target.reset();
    await load();
  } catch (error) {
    byId('message').textContent = error.message;
  }
});

load();
