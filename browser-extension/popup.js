(function () {
  const pill = document.getElementById('status-pill');
  const meta = document.getElementById('sync-meta');
  const listEl = document.getElementById('sites-list');
  const toggleBtn = document.getElementById('toggle-btn');
  const errEl = document.getElementById('err-msg');
  let current = { active: false, blockedWebsites: [], strictMode: false };

  function render(state) {
    current = state || current;
    pill.textContent = current.active ? 'BLOCKING' : 'OFF';
    pill.classList.toggle('on', Boolean(current.active));
    toggleBtn.textContent = current.active ? 'Pause Blocker' : 'Turn Blocker On';
    toggleBtn.classList.toggle('primary', !current.active);

    if (current.active && current.endsAt) {
      meta.textContent = `Active until ${new Date(current.endsAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    } else if (current.lastSyncedAt) {
      meta.textContent = `Last synced ${new Date(current.lastSyncedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    } else {
      meta.textContent = 'Open StudyOS to sync your blocked sites.';
    }

    const sites = Array.isArray(current.blockedWebsites) ? current.blockedWebsites : [];
    listEl.innerHTML = sites.length
      ? sites.map(s => `<div class="site">${s.replace(/[<>&"]/g, '')}</div>`).join('')
      : '<div class="site">No blocked websites configured.</div>';
  }

  chrome.runtime.sendMessage({ type: 'GET_BLOCKER_STATE' }, (res) => {
    if (res?.ok && res.state) render(res.state);
  });

  toggleBtn.addEventListener('click', () => {
    errEl.textContent = '';
    chrome.runtime.sendMessage({ type: 'MANUAL_TOGGLE', active: !current.active }, (res) => {
      if (res?.ok && res.state) render(res.state);
      else errEl.textContent = res?.error || 'Could not toggle blocker.';
    });
  });
})();
