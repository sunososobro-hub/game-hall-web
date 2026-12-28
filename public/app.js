const byId = (id) => document.getElementById(id);
let submissionId = '';

async function call(path, options) {
  const response = await fetch(path, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || '發生錯誤，請稍後再試');
  return data;
}

byId('submit').addEventListener('submit', async (event) => {
  event.preventDefault();
  byId('message').textContent = '送出中…';
  try {
    const data = await call('/api/submissions', { method: 'POST', body: new FormData(event.target) });
    submissionId = data.id;
    byId('token').textContent = data.token;
    byId('verify').hidden = false;
    byId('message').textContent = '';
  } catch (error) {
    byId('message').textContent = error.message;
  }
});

byId('run').addEventListener('click', async () => {
  byId('message').textContent = '檢查中…';
  try {
    const data = await call(`/api/submissions/${submissionId}/verify`, { method: 'POST' });
    byId('checks').replaceChildren(...data.checks.map((check) => {
      const item = document.createElement('li');
      item.textContent = `${check.ok ? '✅' : '❌'} ${check.name}：${check.message}`;
      return item;
    }));
    byId('message').textContent = data.passed ? '通過，等待審核後上架。' : '還沒通過，修正後再按一次。';
  } catch (error) {
    byId('message').textContent = error.message;
  }
});
