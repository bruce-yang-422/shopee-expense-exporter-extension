document.addEventListener('purchase-exporter:session', async event => {
  const {id, action, value} = JSON.parse(event.detail);
  let result;
  try {
    result = await chrome.runtime.sendMessage({type: 'capture-session', action, value});
  } catch {
    result = {ok: false};
  }
  document.dispatchEvent(new CustomEvent(`purchase-exporter:session:${id}`, {
    detail: JSON.stringify(result)
  }));
});
