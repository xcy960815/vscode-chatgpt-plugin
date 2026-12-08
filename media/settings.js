// ChatGPT 设置页（编辑区标签页）。所有内容都用 DOM API 和 textContent 构建，不拼接 HTML。
(function () {
  const vscode = acquireVsCodeApi();
  const nav = document.getElementById('nav');
  const content = document.getElementById('content');

  /** { categories, values, defaults, extras, strings } */
  let model = null;
  let current = (vscode.getState() || {}).category || 'general';
  /** 当前页面上的设置项：key → { item, control, row, reset, error } */
  const controls = new Map();
  /** 自定义组件所在的卡片：widget → card */
  const widgetCards = new Map();
  /** 组件上次渲染时依赖的数据；数据没变就不重新渲染，避免清掉正在输入的 API Key */
  const widgetSignatures = new Map();
  const widgetData = {
    apiKey: (ex) => [ex.hasApiKey, ex.apiKeyMasked],
    models: (ex) => ex.models,
    history: (ex) => [ex.historyCount, ex.historyLimit],
    about: (ex) => [ex.version, ex.vscodeVersion],
  };
  const signatureOf = (widget) => JSON.stringify(widgetData[widget](model.extras));
  /** 当前页面上 API Key 组件的元素，用来显示保存结果 */
  let apiKeyUi = null;
  /** 当前页面上的模型下拉框：{ item, datalist } */
  const comboLists = [];

  const s = (key) => (model && model.strings['chatgpt.settings.ui.' + key]) || key;
  const format = (text, params) =>
    text.replace(/\{(\w+)\}/g, (m, k) => (k in params ? String(params[k]) : m));

  function el(tag, props, children) {
    const node = document.createElement(tag);
    for (const [k, v] of Object.entries(props || {})) {
      if (v === undefined || v === null || v === false) {
        continue;
      }
      if (k === 'className') {
        node.className = v;
      } else if (k === 'text') {
        node.textContent = v;
      } else if (k.startsWith('on')) {
        node.addEventListener(k.slice(2), v);
      } else {
        node.setAttribute(k, v === true ? '' : String(v));
      }
    }
    for (const child of [].concat(children || [])) {
      if (child) {
        node.append(child);
      }
    }
    return node;
  }

  const send = (key, value) => vscode.postMessage({ type: 'settings-update', key, value });

  // ------------------------------------------------------------ 导航

  function navigate(id) {
    if (!model.categories.some((c) => c.id === id)) {
      id = model.categories[0].id;
    }
    current = id;
    vscode.setState({ category: id });
    renderNav();
    renderContent();
    content.scrollTop = 0;
  }

  function renderNav() {
    nav.replaceChildren(
      el('div', { className: 'nav-heading', text: s('navHeading') }),
      ...model.categories.map((c) =>
        el('button', {
          type: 'button',
          className: 'nav-item' + (c.id === current ? ' active' : ''),
          'aria-current': c.id === current ? 'page' : undefined,
          text: c.title,
          onclick: () => navigate(c.id),
        }),
      ),
    );
  }

  // ------------------------------------------------------------ 内容

  function renderContent() {
    controls.clear();
    widgetCards.clear();
    widgetSignatures.clear();
    apiKeyUi = null;
    comboLists.length = 0;
    const category = model.categories.find((c) => c.id === current);
    content.replaceChildren(
      el('header', { className: 'page-header' }, [
        el('h1', { text: category.title }),
        el('p', { className: 'page-description', text: category.description }),
      ]),
      ...category.groups.map((group) => {
        const card = el('div', { className: 'card' });
        for (const item of group.items) {
          if (item.kind === 'widget') {
            // 组件放在单独的容器里，刷新时只替换它，不影响同一张卡片里的设置项
            const holder = el('div', { className: 'widget' }, widgets[item.widget]());
            widgetCards.set(item.widget, holder);
            widgetSignatures.set(item.widget, signatureOf(item.widget));
            card.append(holder);
          } else {
            card.append(renderSetting(item));
          }
        }
        return el('section', { className: 'group' }, [el('h2', { text: group.title }), card]);
      }),
    );
  }

  function renderSetting(item) {
    const id = 'ctl-' + item.key.replace(/[^\w-]/g, '_');
    const control = createControl(item, id);
    const reset = el('button', {
      type: 'button',
      className: 'link-button',
      text: s('resetToDefault'),
      onclick: () => vscode.postMessage({ type: 'settings-reset', key: item.key }),
    });
    const error = el('div', { className: 'row-error', role: 'alert' });
    const row = el('div', { className: 'row' + (item.type === 'text' ? ' stacked' : '') }, [
      el('div', { className: 'row-text' }, [
        el('div', { className: 'row-label' }, [el('label', { for: id, text: item.label }), reset]),
        item.description && el('div', { className: 'row-description', text: item.description }),
        error,
      ]),
      el('div', { className: 'row-control' }, control.node),
    ]);
    controls.set(item.key, { item, control, row, reset, error });
    applyValue(item.key, true);
    return row;
  }

  function createControl(item, id) {
    switch (item.type) {
      case 'boolean': {
        const button = el('button', { type: 'button', className: 'switch', role: 'switch', id });
        const set = (v) => button.setAttribute('aria-checked', String(!!v));
        button.addEventListener('click', () => {
          const next = button.getAttribute('aria-checked') !== 'true';
          set(next);
          send(item.key, next);
        });
        return { node: button, input: button, set };
      }
      case 'enum': {
        if (item.combobox) {
          return createCombobox(item, id);
        }
        const select = el(
          'select',
          { id, onchange: () => send(item.key, select.value) },
          item.options.map((o) => el('option', { value: o.value, text: o.label })),
        );
        return { node: select, input: select, set: (v) => (select.value = v) };
      }
      case 'slider': {
        const output = el('output', { for: id });
        const input = el('input', {
          type: 'range',
          id,
          min: item.min,
          max: item.max,
          step: item.step,
          oninput: () => (output.textContent = input.value),
          onchange: () => send(item.key, Number(input.value)),
        });
        const set = (v) => {
          input.value = String(v);
          output.textContent = String(v);
        };
        return { node: el('div', { className: 'slider' }, [input, output]), input, set };
      }
      case 'number': {
        const input = el('input', {
          type: 'number',
          id,
          min: item.min,
          max: item.max,
          step: item.step || 1,
          onchange: () => send(item.key, input.value),
        });
        return { node: input, input, set: (v) => (input.value = String(v)) };
      }
      case 'text': {
        const textarea = el('textarea', {
          id,
          rows: 4,
          spellcheck: 'false',
          placeholder: item.placeholder,
          onchange: () => send(item.key, textarea.value),
        });
        return { node: textarea, input: textarea, set: (v) => (textarea.value = v) };
      }
      default: {
        const input = el('input', {
          type: 'text',
          id,
          spellcheck: 'false',
          placeholder: item.placeholder,
          onchange: () => send(item.key, input.value),
        });
        return { node: input, input, set: (v) => (input.value = v) };
      }
    }
  }

  /**
   * 可输入搜索的模型下拉框（input + datalist）。
   * 获得焦点时先清空输入框，这样下拉列表会显示全部模型；没有选择新值就恢复原值
   */
  function createCombobox(item, id) {
    const datalist = el('datalist', { id: id + '-options' });
    const input = el('input', {
      type: 'text',
      id,
      list: id + '-options',
      spellcheck: 'false',
      autocomplete: 'off',
      onfocus: () => {
        input.dataset.previous = input.value;
        input.placeholder = input.value;
        input.value = '';
      },
      onblur: () => {
        if (!input.value.trim()) {
          input.value = input.dataset.previous || '';
        }
        input.placeholder = '';
      },
      onchange: () => {
        const value = input.value.trim();
        if (value && value !== input.dataset.previous) {
          send(item.key, value);
        }
      },
      onkeydown: (event) => {
        if (event.key === 'Enter') {
          input.blur();
        }
      },
    });
    comboLists.push({ item, datalist });
    fillModelOptions(datalist, item);
    return { node: el('div', { className: 'combobox' }, [input, datalist]), input, set: (v) => (input.value = v) };
  }

  /** 获取到的模型在前，内置推荐模型在后；推荐和即将下线的模型在选项里标注 */
  function fillModelOptions(datalist, item) {
    const fetched = (model.extras.models && model.extras.models.items) || [];
    const builtin = new Set(item.options.map((o) => o.value));
    const seen = new Set();
    const options = [];
    const add = (value, shutdownDate) => {
      if (seen.has(value)) {
        return;
      }
      seen.add(value);
      const notes = [];
      if (builtin.has(value)) {
        notes.push(s('models.recommended'));
      }
      if (shutdownDate) {
        notes.push(format(s('models.shutdown'), { date: shutdownDate }));
      }
      options.push(el('option', { value, label: notes.join(' · ') || undefined }));
    };
    fetched.forEach((m) => add(m.id, m.shutdownDate));
    item.options.forEach((o) => add(o.value));
    datalist.replaceChildren(...options);
  }

  function refreshComboboxes() {
    for (const { item, datalist } of comboLists) {
      fillModelOptions(datalist, item);
    }
  }

  /** 把最新值写回控件；正在编辑的输入框不覆盖，避免打断输入 */
  function applyValue(key, force) {
    const entry = controls.get(key);
    if (!entry) {
      return;
    }
    const value = model.values[key];
    const typing =
      (['string', 'number', 'text'].includes(entry.item.type) || entry.item.combobox) &&
      document.activeElement === entry.control.input;
    if (force || !typing) {
      entry.control.set(value);
    }
    entry.reset.classList.toggle('hidden', value === model.defaults[key]);
  }

  function showValidation(key, message) {
    const entry = controls.get(key);
    if (entry) {
      entry.error.textContent = message || '';
      entry.row.classList.toggle('invalid', !!message);
    }
  }

  // ------------------------------------------------------------ 自定义组件

  const textRow = (label, description, control) =>
    el('div', { className: 'row' }, [
      el('div', { className: 'row-text' }, [
        el('div', { className: 'row-label', text: label }),
        description && el('div', { className: 'row-description', text: description }),
      ]),
      el('div', { className: 'row-control' }, control),
    ]);

  const button = (text, type, secondary, disabled) =>
    el('button', {
      type: 'button',
      className: 'button' + (secondary ? ' secondary' : ''),
      text,
      disabled,
      onclick: () => vscode.postMessage({ type }),
    });

  const widgets = {
    models: () => {
      const info = model.extras.models || { status: 'idle', count: 0 };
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
        textRow(
          s('models.label'),
          status,
          button(s('models.refresh'), 'models-refresh', true, info.status === 'loading'),
        ),
      ];
    },
    apiKey: () => {
      const ex = model.extras;
      const input = el('input', {
        type: 'password',
        className: 'apikey-input',
        autocomplete: 'off',
        spellcheck: 'false',
        'aria-label': s('apiKey.label'),
        placeholder: ex.hasApiKey ? s('apiKey.placeholderReplace') : s('apiKey.placeholder'),
      });
      const error = el('div', { className: 'row-error', role: 'alert' });
      const save = el('button', {
        type: 'button',
        className: 'button',
        text: ex.hasApiKey ? s('apiKey.update') : s('apiKey.save'),
      });
      const submit = () => {
        const value = input.value.trim();
        if (!value) {
          error.textContent = s('apiKey.empty');
          return;
        }
        error.textContent = '';
        save.disabled = true;
        vscode.postMessage({ type: 'apikey-set', value });
      };
      save.addEventListener('click', submit);
      input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          submit();
        }
      });
      const toggle = el('button', {
        type: 'button',
        className: 'link-button',
        text: s('apiKey.show'),
        onclick: () => {
          const show = input.type === 'password';
          input.type = show ? 'text' : 'password';
          toggle.textContent = show ? s('apiKey.hide') : s('apiKey.show');
        },
      });
      // 清除不弹框：第一次点击变成“确认清除？”，3 秒内再点一次才清除
      const clear =
        ex.hasApiKey &&
        el('button', {
          type: 'button',
          className: 'button secondary',
          text: s('apiKey.clear'),
          onclick: () => {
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
        });
      apiKeyUi = { error, save };
      return [
        textRow(
          s('apiKey.label'),
          s('apiKey.description'),
          el('span', {
            className: 'status' + (ex.hasApiKey ? '' : ' muted'),
            text: ex.hasApiKey ? ex.apiKeyMasked : s('apiKey.notSet'),
          }),
        ),
        el('div', { className: 'row stacked' }, [
          el('div', { className: 'row-control' }, [input, toggle, save, clear]),
          error,
        ]),
      ];
    },
    history: () => {
      const ex = model.extras;
      return [
        textRow(
          s('history.label'),
          format(s('history.description'), { count: ex.historyCount, limit: ex.historyLimit }),
          button(s('history.clear'), 'history-clear', true, ex.historyCount === 0),
        ),
      ];
    },
    about: () => {
      const ex = model.extras;
      const link = (key) => el('a', { href: ex.links[key], text: s('about.' + key) });
      return [
        textRow(s('about.version'), '', el('span', { className: 'status', text: ex.version })),
        textRow(s('about.vscodeVersion'), '', el('span', { className: 'status', text: ex.vscodeVersion })),
        textRow(
          s('about.links'),
          '',
          el('div', { className: 'links' }, ['repository', 'changelog', 'issues', 'marketplace'].map(link)),
        ),
      ];
    },
  };

  function refreshWidgets() {
    for (const [widget, card] of widgetCards) {
      const signature = signatureOf(widget);
      if (widgetSignatures.get(widget) !== signature) {
        widgetSignatures.set(widget, signature);
        card.replaceChildren(...widgets[widget]());
      }
    }
  }

  // ------------------------------------------------------------ 消息

  window.addEventListener('message', (event) => {
    const m = event.data || {};
    if (m.type === 'settings-init') {
      model = {
        categories: m.categories,
        values: m.values,
        defaults: m.defaults,
        extras: m.extras,
        strings: m.strings || {},
      };
      navigate(m.category || current);
      return;
    }
    if (!model) {
      return;
    }
    switch (m.type) {
      case 'settings-values': {
        const previous = model.values;
        model.values = m.values;
        for (const key of Object.keys(m.values)) {
          if (previous[key] !== m.values[key]) {
            applyValue(key, false);
          }
        }
        break;
      }
      case 'settings-validation':
        showValidation(m.key, m.error);
        break;
      case 'settings-extras':
        model.extras = m.extras;
        refreshWidgets();
        refreshComboboxes();
        break;
      case 'apikey-result':
        // 保存成功时组件会随新的掩码重新渲染；失败时在输入框下方显示原因
        if (apiKeyUi) {
          apiKeyUi.error.textContent = m.error || '';
          apiKeyUi.save.disabled = false;
        }
        break;
      case 'settings-navigate':
        navigate(m.category);
        break;
    }
  });

  vscode.postMessage({ type: 'settings-ready' });
})();
