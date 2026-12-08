/**
 * WebView 前端第三方库的统一入口。
 * 由 esbuild 打包成 media/dist/vendor.js（IIFE），挂到 window 上供 media/web-view.js 使用。
 * 这里用 .js 而不是 .ts：不参与扩展端的 tsc 类型检查和 ESLint，只由 esbuild 打包。
 */
// 只打包常用的约 37 种语言（JS/TS、Python、Java、Go、Rust、C/C++、Shell、SQL、JSON、YAML 等），
// 体积远小于全量版本；需要更多语言时在这里用 hljs.registerLanguage 单独注册
import hljs from 'highlight.js/lib/common';
import { marked } from 'marked';
import { markedHighlight } from 'marked-highlight';
import DOMPurify from 'dompurify';
import TurndownService from 'turndown';

Object.assign(window, { hljs, marked, markedHighlight, DOMPurify, TurndownService });
