// ChatGPT 设置页（编辑区标签页）。所有内容都用 DOM API 和 textContent 构建，不拼接 HTML。
(function () {
  const vscode = acquireVsCodeApi();
  const nav = document.getElementById('nav');
  const content = document.getElementById('content');

  const controls = new Map();
  let model;
  const s = (key) => model.strings['chatgpt.settings.ui.' + key] || key;
  const format = (text, params) =>
    text.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));

  function el(tag, props = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
      if (value === undefined || value === false) continue;
      if (key === 'text') node.textContent = value;
      else if (key.startsWith('on')) node.addEventListener(key.slice(2), value);
      else node.setAttribute(key, value === true ? '' : value);
    }
    node.append(...[children].flat().filter(Boolean));
    return node;
  }

  const div = (name, ...children) => el('div', { class: name }, children);
  const button = (text, onclick, style = 'button') =>
    el('button', { type: 'button', class: style, text, onclick });

  function navigate(id) {
    const category = model.categories.find((c) => c.id === id) || model.categories[0];
    vscode.setState({ category: category.id });
    nav.replaceChildren(
      div('nav-heading', s('navHeading')),
      ...model.categories.map((c) =>
        el('button', {
          type: 'button',
          class: 'nav-item' + (c === category ? ' active' : ''),
          'aria-current': c === category ? 'page' : undefined,
          text: c.title,
          onclick: () => navigate(c.id),
        }),
      ),
    );
    controls.clear();
    content.replaceChildren(
      el('header', { class: 'page-header' }, [
        el('h1', { text: category.title }),
        el('p', { class: 'page-description', text: category.description }),
      ]),
      ...category.groups.map((group) =>
        el('section', { class: 'group' }, [
          el('h2', { text: group.title }),
          div('card', ...group.items.map(renderItem)),
        ]),
      ),
    );
    content.scrollTop = 0;
  }

  function row(label, description, control, error, stacked = false) {
    return div(
      stacked ? 'row stacked' : 'row',
      div(
        'row-text',
        el('div', { class: 'row-label' }, label),
        description && div('row-description', description),
        error,
      ),
      div('row-control', control),
    );
  }

  function renderItem(item) {
    const { key, widget } = item;
    if (widget) {
      return el('div', { class: 'widget', id: widget }, widgets[widget](model.widgets[widget]));
    }
    const id = 'ctl-' + key.replace(/[^a-zA-Z0-9_-]/g, '_');
    const control = createControl(item, id);
    const reset = button(
      s('resetToDefault'),
      () => vscode.postMessage({ type: 'settings-reset', key }),
      'link-button',
    );
    const error = el('div', { class: 'row-error', role: 'alert' });
    const label = [el('label', { for: id, text: item.label }), reset];
    const node = row(label, item.description, control.node, error, item.type === 'text');
    function update(value) {
      control.set(value);
      reset.classList.toggle('hidden', value === model.defaults[key]);
    }
    update(model.values[key]);
    controls.set(key, {
      update,
      options: control.options,
      validate(message = '') {
        error.textContent = message;
        node.classList.toggle('invalid', !!message);
      },
    });
    return node;
  }

  function createControl(item, id) {
    const { type, key, min, max, step, placeholder } = item;
    const send = (value) => vscode.postMessage({ type: 'settings-update', key, value });
    if (type === 'boolean') {
      const node = el('button', { type: 'button', class: 'switch', role: 'switch', id });
      const set = (value) => node.setAttribute('aria-checked', value);
      node.onclick = () => {
        const next = node.getAttribute('aria-checked') !== 'true';
        set(next);
        send(next);
      };
      return { node, set };
    }
    if (item.combobox) return createCombobox(item, id, send);
    if (type === 'slider') {
      const input = el('input', { type: 'range', id, min, max, step });
      const output = el('output', { for: id });
      input.oninput = () => (output.textContent = input.value);
      input.onchange = () => send(Number(input.value));
      return {
        node: div('slider', input, output),
        set(value) {
          input.value = value;
          output.textContent = value;
        },
      };
    }
    const text = { id, spellcheck: 'false', placeholder };
    let node;
    switch (type) {
      case 'enum':
        node = el(
          'select',
          { id },
          item.options.map((o) => el('option', { value: o.value, text: o.label })),
        );
        break;
      case 'number':
        node = el('input', { type, id, min, max, step: step || 1 });
        break;
      case 'text':
        node = el('textarea', { ...text, rows: 4 });
        break;
      default:
        node = el('input', { ...text, type: 'text' });
    }
    node.onchange = () => send(node.value);
    return {
      node,
      set(value) {
        if (type === 'enum' || document.activeElement !== node) node.value = value;
      },
    };
  }

  function createCombobox(item, id, send) {
    const list = el('datalist', { id: id + '-options' });
    const input = el('input', {
      type: 'text',
      id,
      list: list.id,
      spellcheck: 'false',
      autocomplete: 'off',
    });
    // 聚焦时清空以显示所有选项，未选择时恢复最新值。
    input.onfocus = () => {
      input.placeholder = input.value;
      input.value = '';
    };
    input.onblur = () => {
      if (!input.value.trim()) input.value = model.values[item.key];
      input.placeholder = '';
    };
    input.onchange = () => {
      const value = input.value.trim();
      if (value && value !== model.values[item.key]) send(value);
    };
    input.onkeydown = (event) => {
      if (event.key === 'Enter') input.blur();
    };

    const builtin = new Set(item.options.map((o) => o.value));
    function options() {
      // 获取到的模型排在前面，按名称去重并保留下线日期。
      const fetched = new Map(model.widgets.models.items.map((m) => [m.id, m.shutdownDate]));
      const names = new Set([...fetched.keys(), ...builtin]);
      list.replaceChildren(
        ...Array.from(names, (value) => {
          const date = fetched.get(value);
          const label = [
            builtin.has(value) && s('models.recommended'),
            date && format(s('models.shutdown'), { date }),
          ]
            .filter(Boolean)
            .join(' · ');
          return el('option', { value, label: label || undefined });
        }),
      );
    }
    options();
    return {
      node: div('combobox', input, list),
      options,
      set(value) {
        if (document.activeElement !== input) input.value = value;
      },
    };
  }

  function action(text, type, disabled) {
    const node = button(s(text), () => vscode.postMessage({ type }), 'button secondary');
    node.disabled = disabled;
    return node;
  }

  const widgets = {
    models(info) {
      const time = info.fetchedAt ? new Date(info.fetchedAt).toLocaleString() : '';
      let status = s('models.idle');
      if (info.status === 'loading') {
        status = s('models.loading');
      } else if (info.status === 'ok') {
        status = format(s('models.loaded'), { count: info.count, time });
      } else if (info.status === 'error') {
        status = format(s('models.error'), { error: info.error || '' });
        if (info.count > 0) {
          status += ' ' + format(s('models.cached'), { count: info.count, time });
        }
      }
      return [
        row(
          s('models.label'),
          status,
          action('models.refresh', 'models-refresh', info.status === 'loading'),
        ),
      ];
    },
    apiKey(masked) {
      const input = el('input', {
        type: 'password',
        class: 'apikey-input',
        autocomplete: 'off',
        spellcheck: 'false',
        'aria-label': s('apiKey.label'),
        placeholder: masked ? s('apiKey.placeholderReplace') : s('apiKey.placeholder'),
      });
      const error = el('div', { class: 'row-error', role: 'alert' });
      const save = button(s(masked ? 'apiKey.update' : 'apiKey.save'), () => {
        const value = input.value.trim();
        if (!value) {
          error.textContent = s('apiKey.empty');
          return;
        }
        error.textContent = '';
        save.disabled = true;
        vscode.postMessage({ type: 'apikey-set', value });
      });
      input.onkeydown = (event) => {
        if (event.key === 'Enter') save.click();
      };
      const toggle = button(
        s('apiKey.show'),
        () => {
          const show = input.type === 'password';
          input.type = show ? 'text' : 'password';
          toggle.textContent = s(show ? 'apiKey.hide' : 'apiKey.show');
        },
        'link-button',
      );
      // 三秒内再次点击才清除。
      const clear =
        masked &&
        button(
          s('apiKey.clear'),
          () => {
            if (clear.dataset.confirm) {
              vscode.postMessage({ type: 'apikey-clear' });
              return;
            }
            clear.dataset.confirm = '1';
            clear.textContent = s('apiKey.clearConfirm');
            setTimeout(() => {
              delete clear.dataset.confirm;
              clear.textContent = s('apiKey.clear');
            }, 3000);
          },
          'button secondary',
        );
      const status = el('span', {
        class: masked ? 'status' : 'status muted',
        text: masked || s('apiKey.notSet'),
      });
      return [
        row(s('apiKey.label'), s('apiKey.description'), status),
        div('row stacked', div('row-control', input, toggle, save, clear), error),
      ];
    },
    history(count) {
      const description = format(s('history.description'), { count, limit: model.historyLimit });
      return [
        row(s('history.label'), description, action('history.clear', 'history-clear', count === 0)),
      ];
    },
    about(info) {
      const links = Object.entries(info.links).map(([key, href]) =>
        el('a', { href, text: s('about.' + key) }),
      );
      return [
        row(s('about.version'), '', el('span', { class: 'status', text: info.version })),
        row(
          s('about.vscodeVersion'),
          '',
          el('span', { class: 'status', text: info.vscodeVersion }),
        ),
        row(s('about.links'), '', div('links', ...links)),
      ];
    },
  };

  window.addEventListener('message', ({ data: m }) => {
    if (m.type === 'settings-init') {
      model = m;
      navigate(m.category || vscode.getState()?.category || 'general');
      return;
    }
    if (!model) return;
    switch (m.type) {
      case 'settings-change':
        model.values[m.key] = m.value;
        controls.get(m.key)?.update(m.value);
        controls.get(m.key)?.validate();
        break;
      case 'settings-validation':
        controls.get(m.key)?.validate(m.error);
        break;
      case 'widget-change': {
        if (model.widgets[m.widget] === m.value) return;
        model.widgets[m.widget] = m.value;
        document.getElementById(m.widget)?.replaceChildren(...widgets[m.widget](m.value));
        if (m.widget === 'models') {
          const combo = controls.get('gpt.model');
          combo?.options();
          // 刷新列表时仅在已保存的模型实际变化时更新输入框，保留未通过校验的输入。
          if (model.values['gpt.model'] !== m.model) {
            model.values['gpt.model'] = m.model;
            combo?.update(m.model);
          }
        }
        break;
      }
      case 'apikey-result': {
        const save = content.querySelector('#apiKey .button');
        if (save) {
          content.querySelector('#apiKey .row-error').textContent = m.error || '';
          save.disabled = false;
        }
        break;
      }
      case 'settings-navigate':
        navigate(m.category);
        break;
    }
  });

  vscode.postMessage({ type: 'settings-ready' });
})();
