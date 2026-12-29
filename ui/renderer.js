"use strict";
(() => {
  var __create = Object.create;
  var __defProp = Object.defineProperty;
  var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
  var __getOwnPropNames = Object.getOwnPropertyNames;
  var __getProtoOf = Object.getPrototypeOf;
  var __hasOwnProp = Object.prototype.hasOwnProperty;
  var __commonJS = (cb, mod) => function __require() {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  };
  var __copyProps = (to, from, except, desc) => {
    if (from && typeof from === "object" || typeof from === "function") {
      for (let key of __getOwnPropNames(from))
        if (!__hasOwnProp.call(to, key) && key !== except)
          __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
    }
    return to;
  };
  var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
    // If the importer is in node compatibility mode or this is not an ESM
    // file that has been converted to a CommonJS file using a Babel-
    // compatible transform (i.e. "__esModule" has not been set), then set
    // "default" to the CommonJS "module.exports" for node compatibility.
    isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
    mod
  ));

  // node_modules/@xterm/addon-fit/lib/addon-fit.js
  var require_addon_fit = __commonJS({
    "node_modules/@xterm/addon-fit/lib/addon-fit.js"(exports, module) {
      !(function(e, t) {
        "object" == typeof exports && "object" == typeof module ? module.exports = t() : "function" == typeof define && define.amd ? define([], t) : "object" == typeof exports ? exports.FitAddon = t() : e.FitAddon = t();
      })(self, (() => (() => {
        "use strict";
        var e = {};
        return (() => {
          var t = e;
          Object.defineProperty(t, "__esModule", { value: true }), t.FitAddon = void 0, t.FitAddon = class {
            activate(e2) {
              this._terminal = e2;
            }
            dispose() {
            }
            fit() {
              const e2 = this.proposeDimensions();
              if (!e2 || !this._terminal || isNaN(e2.cols) || isNaN(e2.rows)) return;
              const t2 = this._terminal._core;
              this._terminal.rows === e2.rows && this._terminal.cols === e2.cols || (t2._renderService.clear(), this._terminal.resize(e2.cols, e2.rows));
            }
            proposeDimensions() {
              if (!this._terminal) return;
              if (!this._terminal.element || !this._terminal.element.parentElement) return;
              const e2 = this._terminal._core, t2 = e2._renderService.dimensions;
              if (0 === t2.css.cell.width || 0 === t2.css.cell.height) return;
              const r = 0 === this._terminal.options.scrollback ? 0 : e2.viewport.scrollBarWidth, i = window.getComputedStyle(this._terminal.element.parentElement), o = parseInt(i.getPropertyValue("height")), s = Math.max(0, parseInt(i.getPropertyValue("width"))), n = window.getComputedStyle(this._terminal.element), l = o - (parseInt(n.getPropertyValue("padding-top")) + parseInt(n.getPropertyValue("padding-bottom"))), a = s - (parseInt(n.getPropertyValue("padding-right")) + parseInt(n.getPropertyValue("padding-left"))) - r;
              return { cols: Math.max(2, Math.floor(a / t2.css.cell.width)), rows: Math.max(1, Math.floor(l / t2.css.cell.height)) };
            }
          };
        })(), e;
      })()));
    }
  });

  // node_modules/@xterm/xterm/lib/xterm.js
  var require_xterm = __commonJS({
    "node_modules/@xterm/xterm/lib/xterm.js"(exports, module) {
      !(function(e, t) {
        if ("object" == typeof exports && "object" == typeof module) module.exports = t();
        else if ("function" == typeof define && define.amd) define([], t);
        else {
          var i = t();
          for (var s in i) ("object" == typeof exports ? exports : e)[s] = i[s];
        }
      })(globalThis, (() => (() => {
        "use strict";
        var e = { 4567: function(e2, t2, i2) {
          var s2 = this && this.__decorate || function(e3, t3, i3, s3) {
            var r2, n2 = arguments.length, o2 = n2 < 3 ? t3 : null === s3 ? s3 = Object.getOwnPropertyDescriptor(t3, i3) : s3;
            if ("object" == typeof Reflect && "function" == typeof Reflect.decorate) o2 = Reflect.decorate(e3, t3, i3, s3);
            else for (var a2 = e3.length - 1; a2 >= 0; a2--) (r2 = e3[a2]) && (o2 = (n2 < 3 ? r2(o2) : n2 > 3 ? r2(t3, i3, o2) : r2(t3, i3)) || o2);
            return n2 > 3 && o2 && Object.defineProperty(t3, i3, o2), o2;
          }, r = this && this.__param || function(e3, t3) {
            return function(i3, s3) {
              t3(i3, s3, e3);
            };
          };
          Object.defineProperty(t2, "__esModule", { value: true }), t2.AccessibilityManager = void 0;
          const n = i2(9042), o = i2(9924), a = i2(844), h = i2(4725), c = i2(2585), l = i2(3656);
          let d = t2.AccessibilityManager = class extends a.Disposable {
            constructor(e3, t3, i3, s3) {
              super(), this._terminal = e3, this._coreBrowserService = i3, this._renderService = s3, this._rowColumns = /* @__PURE__ */ new WeakMap(), this._liveRegionLineCount = 0, this._charsToConsume = [], this._charsToAnnounce = "", this._accessibilityContainer = this._coreBrowserService.mainDocument.createElement("div"), this._accessibilityContainer.classList.add("xterm-accessibility"), this._rowContainer = this._coreBrowserService.mainDocument.createElement("div"), this._rowContainer.setAttribute("role", "list"), this._rowContainer.classList.add("xterm-accessibility-tree"), this._rowElements = [];
              for (let e4 = 0; e4 < this._terminal.rows; e4++) this._rowElements[e4] = this._createAccessibilityTreeNode(), this._rowContainer.appendChild(this._rowElements[e4]);
              if (this._topBoundaryFocusListener = (e4) => this._handleBoundaryFocus(e4, 0), this._bottomBoundaryFocusListener = (e4) => this._handleBoundaryFocus(e4, 1), this._rowElements[0].addEventListener("focus", this._topBoundaryFocusListener), this._rowElements[this._rowElements.length - 1].addEventListener("focus", this._bottomBoundaryFocusListener), this._refreshRowsDimensions(), this._accessibilityContainer.appendChild(this._rowContainer), this._liveRegion = this._coreBrowserService.mainDocument.createElement("div"), this._liveRegion.classList.add("live-region"), this._liveRegion.setAttribute("aria-live", "assertive"), this._accessibilityContainer.appendChild(this._liveRegion), this._liveRegionDebouncer = this.register(new o.TimeBasedDebouncer(this._renderRows.bind(this))), !this._terminal.element) throw new Error("Cannot enable accessibility before Terminal.open");
              this._terminal.element.insertAdjacentElement("afterbegin", this._accessibilityContainer), this.register(this._terminal.onResize(((e4) => this._handleResize(e4.rows)))), this.register(this._terminal.onRender(((e4) => this._refreshRows(e4.start, e4.end)))), this.register(this._terminal.onScroll((() => this._refreshRows()))), this.register(this._terminal.onA11yChar(((e4) => this._handleChar(e4)))), this.register(this._terminal.onLineFeed((() => this._handleChar("\n")))), this.register(this._terminal.onA11yTab(((e4) => this._handleTab(e4)))), this.register(this._terminal.onKey(((e4) => this._handleKey(e4.key)))), this.register(this._terminal.onBlur((() => this._clearLiveRegion()))), this.register(this._renderService.onDimensionsChange((() => this._refreshRowsDimensions()))), this.register((0, l.addDisposableDomListener)(document, "selectionchange", (() => this._handleSelectionChange()))), this.register(this._coreBrowserService.onDprChange((() => this._refreshRowsDimensions()))), this._refreshRows(), this.register((0, a.toDisposable)((() => {
                this._accessibilityContainer.remove(), this._rowElements.length = 0;
              })));
            }
            _handleTab(e3) {
              for (let t3 = 0; t3 < e3; t3++) this._handleChar(" ");
            }
            _handleChar(e3) {
              this._liveRegionLineCount < 21 && (this._charsToConsume.length > 0 ? this._charsToConsume.shift() !== e3 && (this._charsToAnnounce += e3) : this._charsToAnnounce += e3, "\n" === e3 && (this._liveRegionLineCount++, 21 === this._liveRegionLineCount && (this._liveRegion.textContent += n.tooMuchOutput)));
            }
            _clearLiveRegion() {
              this._liveRegion.textContent = "", this._liveRegionLineCount = 0;
            }
            _handleKey(e3) {
              this._clearLiveRegion(), /\p{Control}/u.test(e3) || this._charsToConsume.push(e3);
            }
            _refreshRows(e3, t3) {
              this._liveRegionDebouncer.refresh(e3, t3, this._terminal.rows);
            }
            _renderRows(e3, t3) {
              const i3 = this._terminal.buffer, s3 = i3.lines.length.toString();
              for (let r2 = e3; r2 <= t3; r2++) {
                const e4 = i3.lines.get(i3.ydisp + r2), t4 = [], n2 = e4?.translateToString(true, void 0, void 0, t4) || "", o2 = (i3.ydisp + r2 + 1).toString(), a2 = this._rowElements[r2];
                a2 && (0 === n2.length ? (a2.innerText = "\xA0", this._rowColumns.set(a2, [0, 1])) : (a2.textContent = n2, this._rowColumns.set(a2, t4)), a2.setAttribute("aria-posinset", o2), a2.setAttribute("aria-setsize", s3));
              }
              this._announceCharacters();
            }
            _announceCharacters() {
              0 !== this._charsToAnnounce.length && (this._liveRegion.textContent += this._charsToAnnounce, this._charsToAnnounce = "");
            }
            _handleBoundaryFocus(e3, t3) {
              const i3 = e3.target, s3 = this._rowElements[0 === t3 ? 1 : this._rowElements.length - 2];
              if (i3.getAttribute("aria-posinset") === (0 === t3 ? "1" : `${this._terminal.buffer.lines.length}`)) return;
              if (e3.relatedTarget !== s3) return;
              let r2, n2;
              if (0 === t3 ? (r2 = i3, n2 = this._rowElements.pop(), this._rowContainer.removeChild(n2)) : (r2 = this._rowElements.shift(), n2 = i3, this._rowContainer.removeChild(r2)), r2.removeEventListener("focus", this._topBoundaryFocusListener), n2.removeEventListener("focus", this._bottomBoundaryFocusListener), 0 === t3) {
                const e4 = this._createAccessibilityTreeNode();
                this._rowElements.unshift(e4), this._rowContainer.insertAdjacentElement("afterbegin", e4);
              } else {
                const e4 = this._createAccessibilityTreeNode();
                this._rowElements.push(e4), this._rowContainer.appendChild(e4);
              }
              this._rowElements[0].addEventListener("focus", this._topBoundaryFocusListener), this._rowElements[this._rowElements.length - 1].addEventListener("focus", this._bottomBoundaryFocusListener), this._terminal.scrollLines(0 === t3 ? -1 : 1), this._rowElements[0 === t3 ? 1 : this._rowElements.length - 2].focus(), e3.preventDefault(), e3.stopImmediatePropagation();
            }
            _handleSelectionChange() {
              if (0 === this._rowElements.length) return;
              const e3 = document.getSelection();
              if (!e3) return;
              if (e3.isCollapsed) return void (this._rowContainer.contains(e3.anchorNode) && this._terminal.clearSelection());
              if (!e3.anchorNode || !e3.focusNode) return void console.error("anchorNode and/or focusNode are null");
              let t3 = { node: e3.anchorNode, offset: e3.anchorOffset }, i3 = { node: e3.focusNode, offset: e3.focusOffset };
              if ((t3.node.compareDocumentPosition(i3.node) & Node.DOCUMENT_POSITION_PRECEDING || t3.node === i3.node && t3.offset > i3.offset) && ([t3, i3] = [i3, t3]), t3.node.compareDocumentPosition(this._rowElements[0]) & (Node.DOCUMENT_POSITION_CONTAINED_BY | Node.DOCUMENT_POSITION_FOLLOWING) && (t3 = { node: this._rowElements[0].childNodes[0], offset: 0 }), !this._rowContainer.contains(t3.node)) return;
              const s3 = this._rowElements.slice(-1)[0];
              if (i3.node.compareDocumentPosition(s3) & (Node.DOCUMENT_POSITION_CONTAINED_BY | Node.DOCUMENT_POSITION_PRECEDING) && (i3 = { node: s3, offset: s3.textContent?.length ?? 0 }), !this._rowContainer.contains(i3.node)) return;
              const r2 = ({ node: e4, offset: t4 }) => {
                const i4 = e4 instanceof Text ? e4.parentNode : e4;
                let s4 = parseInt(i4?.getAttribute("aria-posinset"), 10) - 1;
                if (isNaN(s4)) return console.warn("row is invalid. Race condition?"), null;
                const r3 = this._rowColumns.get(i4);
                if (!r3) return console.warn("columns is null. Race condition?"), null;
                let n3 = t4 < r3.length ? r3[t4] : r3.slice(-1)[0] + 1;
                return n3 >= this._terminal.cols && (++s4, n3 = 0), { row: s4, column: n3 };
              }, n2 = r2(t3), o2 = r2(i3);
              if (n2 && o2) {
                if (n2.row > o2.row || n2.row === o2.row && n2.column >= o2.column) throw new Error("invalid range");
                this._terminal.select(n2.column, n2.row, (o2.row - n2.row) * this._terminal.cols - n2.column + o2.column);
              }
            }
            _handleResize(e3) {
              this._rowElements[this._rowElements.length - 1].removeEventListener("focus", this._bottomBoundaryFocusListener);
              for (let e4 = this._rowContainer.children.length; e4 < this._terminal.rows; e4++) this._rowElements[e4] = this._createAccessibilityTreeNode(), this._rowContainer.appendChild(this._rowElements[e4]);
              for (; this._rowElements.length > e3; ) this._rowContainer.removeChild(this._rowElements.pop());
              this._rowElements[this._rowElements.length - 1].addEventListener("focus", this._bottomBoundaryFocusListener), this._refreshRowsDimensions();
            }
            _createAccessibilityTreeNode() {
              const e3 = this._coreBrowserService.mainDocument.createElement("div");
              return e3.setAttribute("role", "listitem"), e3.tabIndex = -1, this._refreshRowDimensions(e3), e3;
            }
            _refreshRowsDimensions() {
              if (this._renderService.dimensions.css.cell.height) {
                this._accessibilityContainer.style.width = `${this._renderService.dimensions.css.canvas.width}px`, this._rowElements.length !== this._terminal.rows && this._handleResize(this._terminal.rows);
                for (let e3 = 0; e3 < this._terminal.rows; e3++) this._refreshRowDimensions(this._rowElements[e3]);
              }
            }
            _refreshRowDimensions(e3) {
              e3.style.height = `${this._renderService.dimensions.css.cell.height}px`;
            }
          };
          t2.AccessibilityManager = d = s2([r(1, c.IInstantiationService), r(2, h.ICoreBrowserService), r(3, h.IRenderService)], d);
        }, 3614: (e2, t2) => {
          function i2(e3) {
            return e3.replace(/\r?\n/g, "\r");
          }
          function s2(e3, t3) {
            return t3 ? "\x1B[200~" + e3 + "\x1B[201~" : e3;
          }
          function r(e3, t3, r2, n2) {
            e3 = s2(e3 = i2(e3), r2.decPrivateModes.bracketedPasteMode && true !== n2.rawOptions.ignoreBracketedPasteMode), r2.triggerDataEvent(e3, true), t3.value = "";
          }
          function n(e3, t3, i3) {
            const s3 = i3.getBoundingClientRect(), r2 = e3.clientX - s3.left - 10, n2 = e3.clientY - s3.top - 10;
            t3.style.width = "20px", t3.style.height = "20px", t3.style.left = `${r2}px`, t3.style.top = `${n2}px`, t3.style.zIndex = "1000", t3.focus();
          }
          Object.defineProperty(t2, "__esModule", { value: true }), t2.rightClickHandler = t2.moveTextAreaUnderMouseCursor = t2.paste = t2.handlePasteEvent = t2.copyHandler = t2.bracketTextForPaste = t2.prepareTextForTerminal = void 0, t2.prepareTextForTerminal = i2, t2.bracketTextForPaste = s2, t2.copyHandler = function(e3, t3) {
            e3.clipboardData && e3.clipboardData.setData("text/plain", t3.selectionText), e3.preventDefault();
          }, t2.handlePasteEvent = function(e3, t3, i3, s3) {
            e3.stopPropagation(), e3.clipboardData && r(e3.clipboardData.getData("text/plain"), t3, i3, s3);
          }, t2.paste = r, t2.moveTextAreaUnderMouseCursor = n, t2.rightClickHandler = function(e3, t3, i3, s3, r2) {
            n(e3, t3, i3), r2 && s3.rightClickSelect(e3), t3.value = s3.selectionText, t3.select();
          };
        }, 7239: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.ColorContrastCache = void 0;
          const s2 = i2(1505);
          t2.ColorContrastCache = class {
            constructor() {
              this._color = new s2.TwoKeyMap(), this._css = new s2.TwoKeyMap();
            }
            setCss(e3, t3, i3) {
              this._css.set(e3, t3, i3);
            }
            getCss(e3, t3) {
              return this._css.get(e3, t3);
            }
            setColor(e3, t3, i3) {
              this._color.set(e3, t3, i3);
            }
            getColor(e3, t3) {
              return this._color.get(e3, t3);
            }
            clear() {
              this._color.clear(), this._css.clear();
            }
          };
        }, 3656: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.addDisposableDomListener = void 0, t2.addDisposableDomListener = function(e3, t3, i2, s2) {
            e3.addEventListener(t3, i2, s2);
            let r = false;
            return { dispose: () => {
              r || (r = true, e3.removeEventListener(t3, i2, s2));
            } };
          };
        }, 3551: function(e2, t2, i2) {
          var s2 = this && this.__decorate || function(e3, t3, i3, s3) {
            var r2, n2 = arguments.length, o2 = n2 < 3 ? t3 : null === s3 ? s3 = Object.getOwnPropertyDescriptor(t3, i3) : s3;
            if ("object" == typeof Reflect && "function" == typeof Reflect.decorate) o2 = Reflect.decorate(e3, t3, i3, s3);
            else for (var a2 = e3.length - 1; a2 >= 0; a2--) (r2 = e3[a2]) && (o2 = (n2 < 3 ? r2(o2) : n2 > 3 ? r2(t3, i3, o2) : r2(t3, i3)) || o2);
            return n2 > 3 && o2 && Object.defineProperty(t3, i3, o2), o2;
          }, r = this && this.__param || function(e3, t3) {
            return function(i3, s3) {
              t3(i3, s3, e3);
            };
          };
          Object.defineProperty(t2, "__esModule", { value: true }), t2.Linkifier = void 0;
          const n = i2(3656), o = i2(8460), a = i2(844), h = i2(2585), c = i2(4725);
          let l = t2.Linkifier = class extends a.Disposable {
            get currentLink() {
              return this._currentLink;
            }
            constructor(e3, t3, i3, s3, r2) {
              super(), this._element = e3, this._mouseService = t3, this._renderService = i3, this._bufferService = s3, this._linkProviderService = r2, this._linkCacheDisposables = [], this._isMouseOut = true, this._wasResized = false, this._activeLine = -1, this._onShowLinkUnderline = this.register(new o.EventEmitter()), this.onShowLinkUnderline = this._onShowLinkUnderline.event, this._onHideLinkUnderline = this.register(new o.EventEmitter()), this.onHideLinkUnderline = this._onHideLinkUnderline.event, this.register((0, a.getDisposeArrayDisposable)(this._linkCacheDisposables)), this.register((0, a.toDisposable)((() => {
                this._lastMouseEvent = void 0, this._activeProviderReplies?.clear();
              }))), this.register(this._bufferService.onResize((() => {
                this._clearCurrentLink(), this._wasResized = true;
              }))), this.register((0, n.addDisposableDomListener)(this._element, "mouseleave", (() => {
                this._isMouseOut = true, this._clearCurrentLink();
              }))), this.register((0, n.addDisposableDomListener)(this._element, "mousemove", this._handleMouseMove.bind(this))), this.register((0, n.addDisposableDomListener)(this._element, "mousedown", this._handleMouseDown.bind(this))), this.register((0, n.addDisposableDomListener)(this._element, "mouseup", this._handleMouseUp.bind(this)));
            }
            _handleMouseMove(e3) {
              this._lastMouseEvent = e3;
              const t3 = this._positionFromMouseEvent(e3, this._element, this._mouseService);
              if (!t3) return;
              this._isMouseOut = false;
              const i3 = e3.composedPath();
              for (let e4 = 0; e4 < i3.length; e4++) {
                const t4 = i3[e4];
                if (t4.classList.contains("xterm")) break;
                if (t4.classList.contains("xterm-hover")) return;
              }
              this._lastBufferCell && t3.x === this._lastBufferCell.x && t3.y === this._lastBufferCell.y || (this._handleHover(t3), this._lastBufferCell = t3);
            }
            _handleHover(e3) {
              if (this._activeLine !== e3.y || this._wasResized) return this._clearCurrentLink(), this._askForLink(e3, false), void (this._wasResized = false);
              this._currentLink && this._linkAtPosition(this._currentLink.link, e3) || (this._clearCurrentLink(), this._askForLink(e3, true));
            }
            _askForLink(e3, t3) {
              this._activeProviderReplies && t3 || (this._activeProviderReplies?.forEach(((e4) => {
                e4?.forEach(((e5) => {
                  e5.link.dispose && e5.link.dispose();
                }));
              })), this._activeProviderReplies = /* @__PURE__ */ new Map(), this._activeLine = e3.y);
              let i3 = false;
              for (const [s3, r2] of this._linkProviderService.linkProviders.entries()) if (t3) {
                const t4 = this._activeProviderReplies?.get(s3);
                t4 && (i3 = this._checkLinkProviderResult(s3, e3, i3));
              } else r2.provideLinks(e3.y, ((t4) => {
                if (this._isMouseOut) return;
                const r3 = t4?.map(((e4) => ({ link: e4 })));
                this._activeProviderReplies?.set(s3, r3), i3 = this._checkLinkProviderResult(s3, e3, i3), this._activeProviderReplies?.size === this._linkProviderService.linkProviders.length && this._removeIntersectingLinks(e3.y, this._activeProviderReplies);
              }));
            }
            _removeIntersectingLinks(e3, t3) {
              const i3 = /* @__PURE__ */ new Set();
              for (let s3 = 0; s3 < t3.size; s3++) {
                const r2 = t3.get(s3);
                if (r2) for (let t4 = 0; t4 < r2.length; t4++) {
                  const s4 = r2[t4], n2 = s4.link.range.start.y < e3 ? 0 : s4.link.range.start.x, o2 = s4.link.range.end.y > e3 ? this._bufferService.cols : s4.link.range.end.x;
                  for (let e4 = n2; e4 <= o2; e4++) {
                    if (i3.has(e4)) {
                      r2.splice(t4--, 1);
                      break;
                    }
                    i3.add(e4);
                  }
                }
              }
            }
            _checkLinkProviderResult(e3, t3, i3) {
              if (!this._activeProviderReplies) return i3;
              const s3 = this._activeProviderReplies.get(e3);
              let r2 = false;
              for (let t4 = 0; t4 < e3; t4++) this._activeProviderReplies.has(t4) && !this._activeProviderReplies.get(t4) || (r2 = true);
              if (!r2 && s3) {
                const e4 = s3.find(((e5) => this._linkAtPosition(e5.link, t3)));
                e4 && (i3 = true, this._handleNewLink(e4));
              }
              if (this._activeProviderReplies.size === this._linkProviderService.linkProviders.length && !i3) for (let e4 = 0; e4 < this._activeProviderReplies.size; e4++) {
                const s4 = this._activeProviderReplies.get(e4)?.find(((e5) => this._linkAtPosition(e5.link, t3)));
                if (s4) {
                  i3 = true, this._handleNewLink(s4);
                  break;
                }
              }
              return i3;
            }
            _handleMouseDown() {
              this._mouseDownLink = this._currentLink;
            }
            _handleMouseUp(e3) {
              if (!this._currentLink) return;
              const t3 = this._positionFromMouseEvent(e3, this._element, this._mouseService);
              t3 && this._mouseDownLink === this._currentLink && this._linkAtPosition(this._currentLink.link, t3) && this._currentLink.link.activate(e3, this._currentLink.link.text);
            }
            _clearCurrentLink(e3, t3) {
              this._currentLink && this._lastMouseEvent && (!e3 || !t3 || this._currentLink.link.range.start.y >= e3 && this._currentLink.link.range.end.y <= t3) && (this._linkLeave(this._element, this._currentLink.link, this._lastMouseEvent), this._currentLink = void 0, (0, a.disposeArray)(this._linkCacheDisposables));
            }
            _handleNewLink(e3) {
              if (!this._lastMouseEvent) return;
              const t3 = this._positionFromMouseEvent(this._lastMouseEvent, this._element, this._mouseService);
              t3 && this._linkAtPosition(e3.link, t3) && (this._currentLink = e3, this._currentLink.state = { decorations: { underline: void 0 === e3.link.decorations || e3.link.decorations.underline, pointerCursor: void 0 === e3.link.decorations || e3.link.decorations.pointerCursor }, isHovered: true }, this._linkHover(this._element, e3.link, this._lastMouseEvent), e3.link.decorations = {}, Object.defineProperties(e3.link.decorations, { pointerCursor: { get: () => this._currentLink?.state?.decorations.pointerCursor, set: (e4) => {
                this._currentLink?.state && this._currentLink.state.decorations.pointerCursor !== e4 && (this._currentLink.state.decorations.pointerCursor = e4, this._currentLink.state.isHovered && this._element.classList.toggle("xterm-cursor-pointer", e4));
              } }, underline: { get: () => this._currentLink?.state?.decorations.underline, set: (t4) => {
                this._currentLink?.state && this._currentLink?.state?.decorations.underline !== t4 && (this._currentLink.state.decorations.underline = t4, this._currentLink.state.isHovered && this._fireUnderlineEvent(e3.link, t4));
              } } }), this._linkCacheDisposables.push(this._renderService.onRenderedViewportChange(((e4) => {
                if (!this._currentLink) return;
                const t4 = 0 === e4.start ? 0 : e4.start + 1 + this._bufferService.buffer.ydisp, i3 = this._bufferService.buffer.ydisp + 1 + e4.end;
                if (this._currentLink.link.range.start.y >= t4 && this._currentLink.link.range.end.y <= i3 && (this._clearCurrentLink(t4, i3), this._lastMouseEvent)) {
                  const e5 = this._positionFromMouseEvent(this._lastMouseEvent, this._element, this._mouseService);
                  e5 && this._askForLink(e5, false);
                }
              }))));
            }
            _linkHover(e3, t3, i3) {
              this._currentLink?.state && (this._currentLink.state.isHovered = true, this._currentLink.state.decorations.underline && this._fireUnderlineEvent(t3, true), this._currentLink.state.decorations.pointerCursor && e3.classList.add("xterm-cursor-pointer")), t3.hover && t3.hover(i3, t3.text);
            }
            _fireUnderlineEvent(e3, t3) {
              const i3 = e3.range, s3 = this._bufferService.buffer.ydisp, r2 = this._createLinkUnderlineEvent(i3.start.x - 1, i3.start.y - s3 - 1, i3.end.x, i3.end.y - s3 - 1, void 0);
              (t3 ? this._onShowLinkUnderline : this._onHideLinkUnderline).fire(r2);
            }
            _linkLeave(e3, t3, i3) {
              this._currentLink?.state && (this._currentLink.state.isHovered = false, this._currentLink.state.decorations.underline && this._fireUnderlineEvent(t3, false), this._currentLink.state.decorations.pointerCursor && e3.classList.remove("xterm-cursor-pointer")), t3.leave && t3.leave(i3, t3.text);
            }
            _linkAtPosition(e3, t3) {
              const i3 = e3.range.start.y * this._bufferService.cols + e3.range.start.x, s3 = e3.range.end.y * this._bufferService.cols + e3.range.end.x, r2 = t3.y * this._bufferService.cols + t3.x;
              return i3 <= r2 && r2 <= s3;
            }
            _positionFromMouseEvent(e3, t3, i3) {
              const s3 = i3.getCoords(e3, t3, this._bufferService.cols, this._bufferService.rows);
              if (s3) return { x: s3[0], y: s3[1] + this._bufferService.buffer.ydisp };
            }
            _createLinkUnderlineEvent(e3, t3, i3, s3, r2) {
              return { x1: e3, y1: t3, x2: i3, y2: s3, cols: this._bufferService.cols, fg: r2 };
            }
          };
          t2.Linkifier = l = s2([r(1, c.IMouseService), r(2, c.IRenderService), r(3, h.IBufferService), r(4, c.ILinkProviderService)], l);
        }, 9042: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.tooMuchOutput = t2.promptLabel = void 0, t2.promptLabel = "Terminal input", t2.tooMuchOutput = "Too much output to announce, navigate to rows manually to read";
        }, 3730: function(e2, t2, i2) {
          var s2 = this && this.__decorate || function(e3, t3, i3, s3) {
            var r2, n2 = arguments.length, o2 = n2 < 3 ? t3 : null === s3 ? s3 = Object.getOwnPropertyDescriptor(t3, i3) : s3;
            if ("object" == typeof Reflect && "function" == typeof Reflect.decorate) o2 = Reflect.decorate(e3, t3, i3, s3);
            else for (var a2 = e3.length - 1; a2 >= 0; a2--) (r2 = e3[a2]) && (o2 = (n2 < 3 ? r2(o2) : n2 > 3 ? r2(t3, i3, o2) : r2(t3, i3)) || o2);
            return n2 > 3 && o2 && Object.defineProperty(t3, i3, o2), o2;
          }, r = this && this.__param || function(e3, t3) {
            return function(i3, s3) {
              t3(i3, s3, e3);
            };
          };
          Object.defineProperty(t2, "__esModule", { value: true }), t2.OscLinkProvider = void 0;
          const n = i2(511), o = i2(2585);
          let a = t2.OscLinkProvider = class {
            constructor(e3, t3, i3) {
              this._bufferService = e3, this._optionsService = t3, this._oscLinkService = i3;
            }
            provideLinks(e3, t3) {
              const i3 = this._bufferService.buffer.lines.get(e3 - 1);
              if (!i3) return void t3(void 0);
              const s3 = [], r2 = this._optionsService.rawOptions.linkHandler, o2 = new n.CellData(), a2 = i3.getTrimmedLength();
              let c = -1, l = -1, d = false;
              for (let t4 = 0; t4 < a2; t4++) if (-1 !== l || i3.hasContent(t4)) {
                if (i3.loadCell(t4, o2), o2.hasExtendedAttrs() && o2.extended.urlId) {
                  if (-1 === l) {
                    l = t4, c = o2.extended.urlId;
                    continue;
                  }
                  d = o2.extended.urlId !== c;
                } else -1 !== l && (d = true);
                if (d || -1 !== l && t4 === a2 - 1) {
                  const i4 = this._oscLinkService.getLinkData(c)?.uri;
                  if (i4) {
                    const n2 = { start: { x: l + 1, y: e3 }, end: { x: t4 + (d || t4 !== a2 - 1 ? 0 : 1), y: e3 } };
                    let o3 = false;
                    if (!r2?.allowNonHttpProtocols) try {
                      const e4 = new URL(i4);
                      ["http:", "https:"].includes(e4.protocol) || (o3 = true);
                    } catch (e4) {
                      o3 = true;
                    }
                    o3 || s3.push({ text: i4, range: n2, activate: (e4, t5) => r2 ? r2.activate(e4, t5, n2) : h(0, t5), hover: (e4, t5) => r2?.hover?.(e4, t5, n2), leave: (e4, t5) => r2?.leave?.(e4, t5, n2) });
                  }
                  d = false, o2.hasExtendedAttrs() && o2.extended.urlId ? (l = t4, c = o2.extended.urlId) : (l = -1, c = -1);
                }
              }
              t3(s3);
            }
          };
          function h(e3, t3) {
            if (confirm(`Do you want to navigate to ${t3}?

WARNING: This link could potentially be dangerous`)) {
              const e4 = window.open();
              if (e4) {
                try {
                  e4.opener = null;
                } catch {
                }
                e4.location.href = t3;
              } else console.warn("Opening link blocked as opener could not be cleared");
            }
          }
          t2.OscLinkProvider = a = s2([r(0, o.IBufferService), r(1, o.IOptionsService), r(2, o.IOscLinkService)], a);
        }, 6193: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.RenderDebouncer = void 0, t2.RenderDebouncer = class {
            constructor(e3, t3) {
              this._renderCallback = e3, this._coreBrowserService = t3, this._refreshCallbacks = [];
            }
            dispose() {
              this._animationFrame && (this._coreBrowserService.window.cancelAnimationFrame(this._animationFrame), this._animationFrame = void 0);
            }
            addRefreshCallback(e3) {
              return this._refreshCallbacks.push(e3), this._animationFrame || (this._animationFrame = this._coreBrowserService.window.requestAnimationFrame((() => this._innerRefresh()))), this._animationFrame;
            }
            refresh(e3, t3, i2) {
              this._rowCount = i2, e3 = void 0 !== e3 ? e3 : 0, t3 = void 0 !== t3 ? t3 : this._rowCount - 1, this._rowStart = void 0 !== this._rowStart ? Math.min(this._rowStart, e3) : e3, this._rowEnd = void 0 !== this._rowEnd ? Math.max(this._rowEnd, t3) : t3, this._animationFrame || (this._animationFrame = this._coreBrowserService.window.requestAnimationFrame((() => this._innerRefresh())));
            }
            _innerRefresh() {
              if (this._animationFrame = void 0, void 0 === this._rowStart || void 0 === this._rowEnd || void 0 === this._rowCount) return void this._runRefreshCallbacks();
              const e3 = Math.max(this._rowStart, 0), t3 = Math.min(this._rowEnd, this._rowCount - 1);
              this._rowStart = void 0, this._rowEnd = void 0, this._renderCallback(e3, t3), this._runRefreshCallbacks();
            }
            _runRefreshCallbacks() {
              for (const e3 of this._refreshCallbacks) e3(0);
              this._refreshCallbacks = [];
            }
          };
        }, 3236: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.Terminal = void 0;
          const s2 = i2(3614), r = i2(3656), n = i2(3551), o = i2(9042), a = i2(3730), h = i2(1680), c = i2(3107), l = i2(5744), d = i2(2950), _ = i2(1296), u = i2(428), f = i2(4269), v = i2(5114), p = i2(8934), g = i2(3230), m = i2(9312), S = i2(4725), C = i2(6731), b = i2(8055), w = i2(8969), y = i2(8460), E = i2(844), k = i2(6114), L = i2(8437), D = i2(2584), R = i2(7399), x = i2(5941), A = i2(9074), B = i2(2585), T = i2(5435), M = i2(4567), O = i2(779);
          class P extends w.CoreTerminal {
            get onFocus() {
              return this._onFocus.event;
            }
            get onBlur() {
              return this._onBlur.event;
            }
            get onA11yChar() {
              return this._onA11yCharEmitter.event;
            }
            get onA11yTab() {
              return this._onA11yTabEmitter.event;
            }
            get onWillOpen() {
              return this._onWillOpen.event;
            }
            constructor(e3 = {}) {
              super(e3), this.browser = k, this._keyDownHandled = false, this._keyDownSeen = false, this._keyPressHandled = false, this._unprocessedDeadKey = false, this._accessibilityManager = this.register(new E.MutableDisposable()), this._onCursorMove = this.register(new y.EventEmitter()), this.onCursorMove = this._onCursorMove.event, this._onKey = this.register(new y.EventEmitter()), this.onKey = this._onKey.event, this._onRender = this.register(new y.EventEmitter()), this.onRender = this._onRender.event, this._onSelectionChange = this.register(new y.EventEmitter()), this.onSelectionChange = this._onSelectionChange.event, this._onTitleChange = this.register(new y.EventEmitter()), this.onTitleChange = this._onTitleChange.event, this._onBell = this.register(new y.EventEmitter()), this.onBell = this._onBell.event, this._onFocus = this.register(new y.EventEmitter()), this._onBlur = this.register(new y.EventEmitter()), this._onA11yCharEmitter = this.register(new y.EventEmitter()), this._onA11yTabEmitter = this.register(new y.EventEmitter()), this._onWillOpen = this.register(new y.EventEmitter()), this._setup(), this._decorationService = this._instantiationService.createInstance(A.DecorationService), this._instantiationService.setService(B.IDecorationService, this._decorationService), this._linkProviderService = this._instantiationService.createInstance(O.LinkProviderService), this._instantiationService.setService(S.ILinkProviderService, this._linkProviderService), this._linkProviderService.registerLinkProvider(this._instantiationService.createInstance(a.OscLinkProvider)), this.register(this._inputHandler.onRequestBell((() => this._onBell.fire()))), this.register(this._inputHandler.onRequestRefreshRows(((e4, t3) => this.refresh(e4, t3)))), this.register(this._inputHandler.onRequestSendFocus((() => this._reportFocus()))), this.register(this._inputHandler.onRequestReset((() => this.reset()))), this.register(this._inputHandler.onRequestWindowsOptionsReport(((e4) => this._reportWindowsOptions(e4)))), this.register(this._inputHandler.onColor(((e4) => this._handleColorEvent(e4)))), this.register((0, y.forwardEvent)(this._inputHandler.onCursorMove, this._onCursorMove)), this.register((0, y.forwardEvent)(this._inputHandler.onTitleChange, this._onTitleChange)), this.register((0, y.forwardEvent)(this._inputHandler.onA11yChar, this._onA11yCharEmitter)), this.register((0, y.forwardEvent)(this._inputHandler.onA11yTab, this._onA11yTabEmitter)), this.register(this._bufferService.onResize(((e4) => this._afterResize(e4.cols, e4.rows)))), this.register((0, E.toDisposable)((() => {
                this._customKeyEventHandler = void 0, this.element?.parentNode?.removeChild(this.element);
              })));
            }
            _handleColorEvent(e3) {
              if (this._themeService) for (const t3 of e3) {
                let e4, i3 = "";
                switch (t3.index) {
                  case 256:
                    e4 = "foreground", i3 = "10";
                    break;
                  case 257:
                    e4 = "background", i3 = "11";
                    break;
                  case 258:
                    e4 = "cursor", i3 = "12";
                    break;
                  default:
                    e4 = "ansi", i3 = "4;" + t3.index;
                }
                switch (t3.type) {
                  case 0:
                    const s3 = b.color.toColorRGB("ansi" === e4 ? this._themeService.colors.ansi[t3.index] : this._themeService.colors[e4]);
                    this.coreService.triggerDataEvent(`${D.C0.ESC}]${i3};${(0, x.toRgbString)(s3)}${D.C1_ESCAPED.ST}`);
                    break;
                  case 1:
                    if ("ansi" === e4) this._themeService.modifyColors(((e5) => e5.ansi[t3.index] = b.channels.toColor(...t3.color)));
                    else {
                      const i4 = e4;
                      this._themeService.modifyColors(((e5) => e5[i4] = b.channels.toColor(...t3.color)));
                    }
                    break;
                  case 2:
                    this._themeService.restoreColor(t3.index);
                }
              }
            }
            _setup() {
              super._setup(), this._customKeyEventHandler = void 0;
            }
            get buffer() {
              return this.buffers.active;
            }
            focus() {
              this.textarea && this.textarea.focus({ preventScroll: true });
            }
            _handleScreenReaderModeOptionChange(e3) {
              e3 ? !this._accessibilityManager.value && this._renderService && (this._accessibilityManager.value = this._instantiationService.createInstance(M.AccessibilityManager, this)) : this._accessibilityManager.clear();
            }
            _handleTextAreaFocus(e3) {
              this.coreService.decPrivateModes.sendFocus && this.coreService.triggerDataEvent(D.C0.ESC + "[I"), this.element.classList.add("focus"), this._showCursor(), this._onFocus.fire();
            }
            blur() {
              return this.textarea?.blur();
            }
            _handleTextAreaBlur() {
              this.textarea.value = "", this.refresh(this.buffer.y, this.buffer.y), this.coreService.decPrivateModes.sendFocus && this.coreService.triggerDataEvent(D.C0.ESC + "[O"), this.element.classList.remove("focus"), this._onBlur.fire();
            }
            _syncTextArea() {
              if (!this.textarea || !this.buffer.isCursorInViewport || this._compositionHelper.isComposing || !this._renderService) return;
              const e3 = this.buffer.ybase + this.buffer.y, t3 = this.buffer.lines.get(e3);
              if (!t3) return;
              const i3 = Math.min(this.buffer.x, this.cols - 1), s3 = this._renderService.dimensions.css.cell.height, r2 = t3.getWidth(i3), n2 = this._renderService.dimensions.css.cell.width * r2, o2 = this.buffer.y * this._renderService.dimensions.css.cell.height, a2 = i3 * this._renderService.dimensions.css.cell.width;
              this.textarea.style.left = a2 + "px", this.textarea.style.top = o2 + "px", this.textarea.style.width = n2 + "px", this.textarea.style.height = s3 + "px", this.textarea.style.lineHeight = s3 + "px", this.textarea.style.zIndex = "-5";
            }
            _initGlobal() {
              this._bindKeys(), this.register((0, r.addDisposableDomListener)(this.element, "copy", ((e4) => {
                this.hasSelection() && (0, s2.copyHandler)(e4, this._selectionService);
              })));
              const e3 = (e4) => (0, s2.handlePasteEvent)(e4, this.textarea, this.coreService, this.optionsService);
              this.register((0, r.addDisposableDomListener)(this.textarea, "paste", e3)), this.register((0, r.addDisposableDomListener)(this.element, "paste", e3)), k.isFirefox ? this.register((0, r.addDisposableDomListener)(this.element, "mousedown", ((e4) => {
                2 === e4.button && (0, s2.rightClickHandler)(e4, this.textarea, this.screenElement, this._selectionService, this.options.rightClickSelectsWord);
              }))) : this.register((0, r.addDisposableDomListener)(this.element, "contextmenu", ((e4) => {
                (0, s2.rightClickHandler)(e4, this.textarea, this.screenElement, this._selectionService, this.options.rightClickSelectsWord);
              }))), k.isLinux && this.register((0, r.addDisposableDomListener)(this.element, "auxclick", ((e4) => {
                1 === e4.button && (0, s2.moveTextAreaUnderMouseCursor)(e4, this.textarea, this.screenElement);
              })));
            }
            _bindKeys() {
              this.register((0, r.addDisposableDomListener)(this.textarea, "keyup", ((e3) => this._keyUp(e3)), true)), this.register((0, r.addDisposableDomListener)(this.textarea, "keydown", ((e3) => this._keyDown(e3)), true)), this.register((0, r.addDisposableDomListener)(this.textarea, "keypress", ((e3) => this._keyPress(e3)), true)), this.register((0, r.addDisposableDomListener)(this.textarea, "compositionstart", (() => this._compositionHelper.compositionstart()))), this.register((0, r.addDisposableDomListener)(this.textarea, "compositionupdate", ((e3) => this._compositionHelper.compositionupdate(e3)))), this.register((0, r.addDisposableDomListener)(this.textarea, "compositionend", (() => this._compositionHelper.compositionend()))), this.register((0, r.addDisposableDomListener)(this.textarea, "input", ((e3) => this._inputEvent(e3)), true)), this.register(this.onRender((() => this._compositionHelper.updateCompositionElements())));
            }
            open(e3) {
              if (!e3) throw new Error("Terminal requires a parent element.");
              if (e3.isConnected || this._logService.debug("Terminal.open was called on an element that was not attached to the DOM"), this.element?.ownerDocument.defaultView && this._coreBrowserService) return void (this.element.ownerDocument.defaultView !== this._coreBrowserService.window && (this._coreBrowserService.window = this.element.ownerDocument.defaultView));
              this._document = e3.ownerDocument, this.options.documentOverride && this.options.documentOverride instanceof Document && (this._document = this.optionsService.rawOptions.documentOverride), this.element = this._document.createElement("div"), this.element.dir = "ltr", this.element.classList.add("terminal"), this.element.classList.add("xterm"), e3.appendChild(this.element);
              const t3 = this._document.createDocumentFragment();
              this._viewportElement = this._document.createElement("div"), this._viewportElement.classList.add("xterm-viewport"), t3.appendChild(this._viewportElement), this._viewportScrollArea = this._document.createElement("div"), this._viewportScrollArea.classList.add("xterm-scroll-area"), this._viewportElement.appendChild(this._viewportScrollArea), this.screenElement = this._document.createElement("div"), this.screenElement.classList.add("xterm-screen"), this.register((0, r.addDisposableDomListener)(this.screenElement, "mousemove", ((e4) => this.updateCursorStyle(e4)))), this._helperContainer = this._document.createElement("div"), this._helperContainer.classList.add("xterm-helpers"), this.screenElement.appendChild(this._helperContainer), t3.appendChild(this.screenElement), this.textarea = this._document.createElement("textarea"), this.textarea.classList.add("xterm-helper-textarea"), this.textarea.setAttribute("aria-label", o.promptLabel), k.isChromeOS || this.textarea.setAttribute("aria-multiline", "false"), this.textarea.setAttribute("autocorrect", "off"), this.textarea.setAttribute("autocapitalize", "off"), this.textarea.setAttribute("spellcheck", "false"), this.textarea.tabIndex = 0, this._coreBrowserService = this.register(this._instantiationService.createInstance(v.CoreBrowserService, this.textarea, e3.ownerDocument.defaultView ?? window, this._document ?? "undefined" != typeof window ? window.document : null)), this._instantiationService.setService(S.ICoreBrowserService, this._coreBrowserService), this.register((0, r.addDisposableDomListener)(this.textarea, "focus", ((e4) => this._handleTextAreaFocus(e4)))), this.register((0, r.addDisposableDomListener)(this.textarea, "blur", (() => this._handleTextAreaBlur()))), this._helperContainer.appendChild(this.textarea), this._charSizeService = this._instantiationService.createInstance(u.CharSizeService, this._document, this._helperContainer), this._instantiationService.setService(S.ICharSizeService, this._charSizeService), this._themeService = this._instantiationService.createInstance(C.ThemeService), this._instantiationService.setService(S.IThemeService, this._themeService), this._characterJoinerService = this._instantiationService.createInstance(f.CharacterJoinerService), this._instantiationService.setService(S.ICharacterJoinerService, this._characterJoinerService), this._renderService = this.register(this._instantiationService.createInstance(g.RenderService, this.rows, this.screenElement)), this._instantiationService.setService(S.IRenderService, this._renderService), this.register(this._renderService.onRenderedViewportChange(((e4) => this._onRender.fire(e4)))), this.onResize(((e4) => this._renderService.resize(e4.cols, e4.rows))), this._compositionView = this._document.createElement("div"), this._compositionView.classList.add("composition-view"), this._compositionHelper = this._instantiationService.createInstance(d.CompositionHelper, this.textarea, this._compositionView), this._helperContainer.appendChild(this._compositionView), this._mouseService = this._instantiationService.createInstance(p.MouseService), this._instantiationService.setService(S.IMouseService, this._mouseService), this.linkifier = this.register(this._instantiationService.createInstance(n.Linkifier, this.screenElement)), this.element.appendChild(t3);
              try {
                this._onWillOpen.fire(this.element);
              } catch {
              }
              this._renderService.hasRenderer() || this._renderService.setRenderer(this._createRenderer()), this.viewport = this._instantiationService.createInstance(h.Viewport, this._viewportElement, this._viewportScrollArea), this.viewport.onRequestScrollLines(((e4) => this.scrollLines(e4.amount, e4.suppressScrollEvent, 1))), this.register(this._inputHandler.onRequestSyncScrollBar((() => this.viewport.syncScrollArea()))), this.register(this.viewport), this.register(this.onCursorMove((() => {
                this._renderService.handleCursorMove(), this._syncTextArea();
              }))), this.register(this.onResize((() => this._renderService.handleResize(this.cols, this.rows)))), this.register(this.onBlur((() => this._renderService.handleBlur()))), this.register(this.onFocus((() => this._renderService.handleFocus()))), this.register(this._renderService.onDimensionsChange((() => this.viewport.syncScrollArea()))), this._selectionService = this.register(this._instantiationService.createInstance(m.SelectionService, this.element, this.screenElement, this.linkifier)), this._instantiationService.setService(S.ISelectionService, this._selectionService), this.register(this._selectionService.onRequestScrollLines(((e4) => this.scrollLines(e4.amount, e4.suppressScrollEvent)))), this.register(this._selectionService.onSelectionChange((() => this._onSelectionChange.fire()))), this.register(this._selectionService.onRequestRedraw(((e4) => this._renderService.handleSelectionChanged(e4.start, e4.end, e4.columnSelectMode)))), this.register(this._selectionService.onLinuxMouseSelection(((e4) => {
                this.textarea.value = e4, this.textarea.focus(), this.textarea.select();
              }))), this.register(this._onScroll.event(((e4) => {
                this.viewport.syncScrollArea(), this._selectionService.refresh();
              }))), this.register((0, r.addDisposableDomListener)(this._viewportElement, "scroll", (() => this._selectionService.refresh()))), this.register(this._instantiationService.createInstance(c.BufferDecorationRenderer, this.screenElement)), this.register((0, r.addDisposableDomListener)(this.element, "mousedown", ((e4) => this._selectionService.handleMouseDown(e4)))), this.coreMouseService.areMouseEventsActive ? (this._selectionService.disable(), this.element.classList.add("enable-mouse-events")) : this._selectionService.enable(), this.options.screenReaderMode && (this._accessibilityManager.value = this._instantiationService.createInstance(M.AccessibilityManager, this)), this.register(this.optionsService.onSpecificOptionChange("screenReaderMode", ((e4) => this._handleScreenReaderModeOptionChange(e4)))), this.options.overviewRulerWidth && (this._overviewRulerRenderer = this.register(this._instantiationService.createInstance(l.OverviewRulerRenderer, this._viewportElement, this.screenElement))), this.optionsService.onSpecificOptionChange("overviewRulerWidth", ((e4) => {
                !this._overviewRulerRenderer && e4 && this._viewportElement && this.screenElement && (this._overviewRulerRenderer = this.register(this._instantiationService.createInstance(l.OverviewRulerRenderer, this._viewportElement, this.screenElement)));
              })), this._charSizeService.measure(), this.refresh(0, this.rows - 1), this._initGlobal(), this.bindMouse();
            }
            _createRenderer() {
              return this._instantiationService.createInstance(_.DomRenderer, this, this._document, this.element, this.screenElement, this._viewportElement, this._helperContainer, this.linkifier);
            }
            bindMouse() {
              const e3 = this, t3 = this.element;
              function i3(t4) {
                const i4 = e3._mouseService.getMouseReportCoords(t4, e3.screenElement);
                if (!i4) return false;
                let s4, r2;
                switch (t4.overrideType || t4.type) {
                  case "mousemove":
                    r2 = 32, void 0 === t4.buttons ? (s4 = 3, void 0 !== t4.button && (s4 = t4.button < 3 ? t4.button : 3)) : s4 = 1 & t4.buttons ? 0 : 4 & t4.buttons ? 1 : 2 & t4.buttons ? 2 : 3;
                    break;
                  case "mouseup":
                    r2 = 0, s4 = t4.button < 3 ? t4.button : 3;
                    break;
                  case "mousedown":
                    r2 = 1, s4 = t4.button < 3 ? t4.button : 3;
                    break;
                  case "wheel":
                    if (e3._customWheelEventHandler && false === e3._customWheelEventHandler(t4)) return false;
                    if (0 === e3.viewport.getLinesScrolled(t4)) return false;
                    r2 = t4.deltaY < 0 ? 0 : 1, s4 = 4;
                    break;
                  default:
                    return false;
                }
                return !(void 0 === r2 || void 0 === s4 || s4 > 4) && e3.coreMouseService.triggerMouseEvent({ col: i4.col, row: i4.row, x: i4.x, y: i4.y, button: s4, action: r2, ctrl: t4.ctrlKey, alt: t4.altKey, shift: t4.shiftKey });
              }
              const s3 = { mouseup: null, wheel: null, mousedrag: null, mousemove: null }, n2 = { mouseup: (e4) => (i3(e4), e4.buttons || (this._document.removeEventListener("mouseup", s3.mouseup), s3.mousedrag && this._document.removeEventListener("mousemove", s3.mousedrag)), this.cancel(e4)), wheel: (e4) => (i3(e4), this.cancel(e4, true)), mousedrag: (e4) => {
                e4.buttons && i3(e4);
              }, mousemove: (e4) => {
                e4.buttons || i3(e4);
              } };
              this.register(this.coreMouseService.onProtocolChange(((e4) => {
                e4 ? ("debug" === this.optionsService.rawOptions.logLevel && this._logService.debug("Binding to mouse events:", this.coreMouseService.explainEvents(e4)), this.element.classList.add("enable-mouse-events"), this._selectionService.disable()) : (this._logService.debug("Unbinding from mouse events."), this.element.classList.remove("enable-mouse-events"), this._selectionService.enable()), 8 & e4 ? s3.mousemove || (t3.addEventListener("mousemove", n2.mousemove), s3.mousemove = n2.mousemove) : (t3.removeEventListener("mousemove", s3.mousemove), s3.mousemove = null), 16 & e4 ? s3.wheel || (t3.addEventListener("wheel", n2.wheel, { passive: false }), s3.wheel = n2.wheel) : (t3.removeEventListener("wheel", s3.wheel), s3.wheel = null), 2 & e4 ? s3.mouseup || (s3.mouseup = n2.mouseup) : (this._document.removeEventListener("mouseup", s3.mouseup), s3.mouseup = null), 4 & e4 ? s3.mousedrag || (s3.mousedrag = n2.mousedrag) : (this._document.removeEventListener("mousemove", s3.mousedrag), s3.mousedrag = null);
              }))), this.coreMouseService.activeProtocol = this.coreMouseService.activeProtocol, this.register((0, r.addDisposableDomListener)(t3, "mousedown", ((e4) => {
                if (e4.preventDefault(), this.focus(), this.coreMouseService.areMouseEventsActive && !this._selectionService.shouldForceSelection(e4)) return i3(e4), s3.mouseup && this._document.addEventListener("mouseup", s3.mouseup), s3.mousedrag && this._document.addEventListener("mousemove", s3.mousedrag), this.cancel(e4);
              }))), this.register((0, r.addDisposableDomListener)(t3, "wheel", ((e4) => {
                if (!s3.wheel) {
                  if (this._customWheelEventHandler && false === this._customWheelEventHandler(e4)) return false;
                  if (!this.buffer.hasScrollback) {
                    const t4 = this.viewport.getLinesScrolled(e4);
                    if (0 === t4) return;
                    const i4 = D.C0.ESC + (this.coreService.decPrivateModes.applicationCursorKeys ? "O" : "[") + (e4.deltaY < 0 ? "A" : "B");
                    let s4 = "";
                    for (let e5 = 0; e5 < Math.abs(t4); e5++) s4 += i4;
                    return this.coreService.triggerDataEvent(s4, true), this.cancel(e4, true);
                  }
                  return this.viewport.handleWheel(e4) ? this.cancel(e4) : void 0;
                }
              }), { passive: false })), this.register((0, r.addDisposableDomListener)(t3, "touchstart", ((e4) => {
                if (!this.coreMouseService.areMouseEventsActive) return this.viewport.handleTouchStart(e4), this.cancel(e4);
              }), { passive: true })), this.register((0, r.addDisposableDomListener)(t3, "touchmove", ((e4) => {
                if (!this.coreMouseService.areMouseEventsActive) return this.viewport.handleTouchMove(e4) ? void 0 : this.cancel(e4);
              }), { passive: false }));
            }
            refresh(e3, t3) {
              this._renderService?.refreshRows(e3, t3);
            }
            updateCursorStyle(e3) {
              this._selectionService?.shouldColumnSelect(e3) ? this.element.classList.add("column-select") : this.element.classList.remove("column-select");
            }
            _showCursor() {
              this.coreService.isCursorInitialized || (this.coreService.isCursorInitialized = true, this.refresh(this.buffer.y, this.buffer.y));
            }
            scrollLines(e3, t3, i3 = 0) {
              1 === i3 ? (super.scrollLines(e3, t3, i3), this.refresh(0, this.rows - 1)) : this.viewport?.scrollLines(e3);
            }
            paste(e3) {
              (0, s2.paste)(e3, this.textarea, this.coreService, this.optionsService);
            }
            attachCustomKeyEventHandler(e3) {
              this._customKeyEventHandler = e3;
            }
            attachCustomWheelEventHandler(e3) {
              this._customWheelEventHandler = e3;
            }
            registerLinkProvider(e3) {
              return this._linkProviderService.registerLinkProvider(e3);
            }
            registerCharacterJoiner(e3) {
              if (!this._characterJoinerService) throw new Error("Terminal must be opened first");
              const t3 = this._characterJoinerService.register(e3);
              return this.refresh(0, this.rows - 1), t3;
            }
            deregisterCharacterJoiner(e3) {
              if (!this._characterJoinerService) throw new Error("Terminal must be opened first");
              this._characterJoinerService.deregister(e3) && this.refresh(0, this.rows - 1);
            }
            get markers() {
              return this.buffer.markers;
            }
            registerMarker(e3) {
              return this.buffer.addMarker(this.buffer.ybase + this.buffer.y + e3);
            }
            registerDecoration(e3) {
              return this._decorationService.registerDecoration(e3);
            }
            hasSelection() {
              return !!this._selectionService && this._selectionService.hasSelection;
            }
            select(e3, t3, i3) {
              this._selectionService.setSelection(e3, t3, i3);
            }
            getSelection() {
              return this._selectionService ? this._selectionService.selectionText : "";
            }
            getSelectionPosition() {
              if (this._selectionService && this._selectionService.hasSelection) return { start: { x: this._selectionService.selectionStart[0], y: this._selectionService.selectionStart[1] }, end: { x: this._selectionService.selectionEnd[0], y: this._selectionService.selectionEnd[1] } };
            }
            clearSelection() {
              this._selectionService?.clearSelection();
            }
            selectAll() {
              this._selectionService?.selectAll();
            }
            selectLines(e3, t3) {
              this._selectionService?.selectLines(e3, t3);
            }
            _keyDown(e3) {
              if (this._keyDownHandled = false, this._keyDownSeen = true, this._customKeyEventHandler && false === this._customKeyEventHandler(e3)) return false;
              const t3 = this.browser.isMac && this.options.macOptionIsMeta && e3.altKey;
              if (!t3 && !this._compositionHelper.keydown(e3)) return this.options.scrollOnUserInput && this.buffer.ybase !== this.buffer.ydisp && this.scrollToBottom(), false;
              t3 || "Dead" !== e3.key && "AltGraph" !== e3.key || (this._unprocessedDeadKey = true);
              const i3 = (0, R.evaluateKeyboardEvent)(e3, this.coreService.decPrivateModes.applicationCursorKeys, this.browser.isMac, this.options.macOptionIsMeta);
              if (this.updateCursorStyle(e3), 3 === i3.type || 2 === i3.type) {
                const t4 = this.rows - 1;
                return this.scrollLines(2 === i3.type ? -t4 : t4), this.cancel(e3, true);
              }
              return 1 === i3.type && this.selectAll(), !!this._isThirdLevelShift(this.browser, e3) || (i3.cancel && this.cancel(e3, true), !i3.key || !!(e3.key && !e3.ctrlKey && !e3.altKey && !e3.metaKey && 1 === e3.key.length && e3.key.charCodeAt(0) >= 65 && e3.key.charCodeAt(0) <= 90) || (this._unprocessedDeadKey ? (this._unprocessedDeadKey = false, true) : (i3.key !== D.C0.ETX && i3.key !== D.C0.CR || (this.textarea.value = ""), this._onKey.fire({ key: i3.key, domEvent: e3 }), this._showCursor(), this.coreService.triggerDataEvent(i3.key, true), !this.optionsService.rawOptions.screenReaderMode || e3.altKey || e3.ctrlKey ? this.cancel(e3, true) : void (this._keyDownHandled = true))));
            }
            _isThirdLevelShift(e3, t3) {
              const i3 = e3.isMac && !this.options.macOptionIsMeta && t3.altKey && !t3.ctrlKey && !t3.metaKey || e3.isWindows && t3.altKey && t3.ctrlKey && !t3.metaKey || e3.isWindows && t3.getModifierState("AltGraph");
              return "keypress" === t3.type ? i3 : i3 && (!t3.keyCode || t3.keyCode > 47);
            }
            _keyUp(e3) {
              this._keyDownSeen = false, this._customKeyEventHandler && false === this._customKeyEventHandler(e3) || ((function(e4) {
                return 16 === e4.keyCode || 17 === e4.keyCode || 18 === e4.keyCode;
              })(e3) || this.focus(), this.updateCursorStyle(e3), this._keyPressHandled = false);
            }
            _keyPress(e3) {
              let t3;
              if (this._keyPressHandled = false, this._keyDownHandled) return false;
              if (this._customKeyEventHandler && false === this._customKeyEventHandler(e3)) return false;
              if (this.cancel(e3), e3.charCode) t3 = e3.charCode;
              else if (null === e3.which || void 0 === e3.which) t3 = e3.keyCode;
              else {
                if (0 === e3.which || 0 === e3.charCode) return false;
                t3 = e3.which;
              }
              return !(!t3 || (e3.altKey || e3.ctrlKey || e3.metaKey) && !this._isThirdLevelShift(this.browser, e3) || (t3 = String.fromCharCode(t3), this._onKey.fire({ key: t3, domEvent: e3 }), this._showCursor(), this.coreService.triggerDataEvent(t3, true), this._keyPressHandled = true, this._unprocessedDeadKey = false, 0));
            }
            _inputEvent(e3) {
              if (e3.data && "insertText" === e3.inputType && (!e3.composed || !this._keyDownSeen) && !this.optionsService.rawOptions.screenReaderMode) {
                if (this._keyPressHandled) return false;
                this._unprocessedDeadKey = false;
                const t3 = e3.data;
                return this.coreService.triggerDataEvent(t3, true), this.cancel(e3), true;
              }
              return false;
            }
            resize(e3, t3) {
              e3 !== this.cols || t3 !== this.rows ? super.resize(e3, t3) : this._charSizeService && !this._charSizeService.hasValidSize && this._charSizeService.measure();
            }
            _afterResize(e3, t3) {
              this._charSizeService?.measure(), this.viewport?.syncScrollArea(true);
            }
            clear() {
              if (0 !== this.buffer.ybase || 0 !== this.buffer.y) {
                this.buffer.clearAllMarkers(), this.buffer.lines.set(0, this.buffer.lines.get(this.buffer.ybase + this.buffer.y)), this.buffer.lines.length = 1, this.buffer.ydisp = 0, this.buffer.ybase = 0, this.buffer.y = 0;
                for (let e3 = 1; e3 < this.rows; e3++) this.buffer.lines.push(this.buffer.getBlankLine(L.DEFAULT_ATTR_DATA));
                this._onScroll.fire({ position: this.buffer.ydisp, source: 0 }), this.viewport?.reset(), this.refresh(0, this.rows - 1);
              }
            }
            reset() {
              this.options.rows = this.rows, this.options.cols = this.cols;
              const e3 = this._customKeyEventHandler;
              this._setup(), super.reset(), this._selectionService?.reset(), this._decorationService.reset(), this.viewport?.reset(), this._customKeyEventHandler = e3, this.refresh(0, this.rows - 1);
            }
            clearTextureAtlas() {
              this._renderService?.clearTextureAtlas();
            }
            _reportFocus() {
              this.element?.classList.contains("focus") ? this.coreService.triggerDataEvent(D.C0.ESC + "[I") : this.coreService.triggerDataEvent(D.C0.ESC + "[O");
            }
            _reportWindowsOptions(e3) {
              if (this._renderService) switch (e3) {
                case T.WindowsOptionsReportType.GET_WIN_SIZE_PIXELS:
                  const e4 = this._renderService.dimensions.css.canvas.width.toFixed(0), t3 = this._renderService.dimensions.css.canvas.height.toFixed(0);
                  this.coreService.triggerDataEvent(`${D.C0.ESC}[4;${t3};${e4}t`);
                  break;
                case T.WindowsOptionsReportType.GET_CELL_SIZE_PIXELS:
                  const i3 = this._renderService.dimensions.css.cell.width.toFixed(0), s3 = this._renderService.dimensions.css.cell.height.toFixed(0);
                  this.coreService.triggerDataEvent(`${D.C0.ESC}[6;${s3};${i3}t`);
              }
            }
            cancel(e3, t3) {
              if (this.options.cancelEvents || t3) return e3.preventDefault(), e3.stopPropagation(), false;
            }
          }
          t2.Terminal = P;
        }, 9924: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.TimeBasedDebouncer = void 0, t2.TimeBasedDebouncer = class {
            constructor(e3, t3 = 1e3) {
              this._renderCallback = e3, this._debounceThresholdMS = t3, this._lastRefreshMs = 0, this._additionalRefreshRequested = false;
            }
            dispose() {
              this._refreshTimeoutID && clearTimeout(this._refreshTimeoutID);
            }
            refresh(e3, t3, i2) {
              this._rowCount = i2, e3 = void 0 !== e3 ? e3 : 0, t3 = void 0 !== t3 ? t3 : this._rowCount - 1, this._rowStart = void 0 !== this._rowStart ? Math.min(this._rowStart, e3) : e3, this._rowEnd = void 0 !== this._rowEnd ? Math.max(this._rowEnd, t3) : t3;
              const s2 = Date.now();
              if (s2 - this._lastRefreshMs >= this._debounceThresholdMS) this._lastRefreshMs = s2, this._innerRefresh();
              else if (!this._additionalRefreshRequested) {
                const e4 = s2 - this._lastRefreshMs, t4 = this._debounceThresholdMS - e4;
                this._additionalRefreshRequested = true, this._refreshTimeoutID = window.setTimeout((() => {
                  this._lastRefreshMs = Date.now(), this._innerRefresh(), this._additionalRefreshRequested = false, this._refreshTimeoutID = void 0;
                }), t4);
              }
            }
            _innerRefresh() {
              if (void 0 === this._rowStart || void 0 === this._rowEnd || void 0 === this._rowCount) return;
              const e3 = Math.max(this._rowStart, 0), t3 = Math.min(this._rowEnd, this._rowCount - 1);
              this._rowStart = void 0, this._rowEnd = void 0, this._renderCallback(e3, t3);
            }
          };
        }, 1680: function(e2, t2, i2) {
          var s2 = this && this.__decorate || function(e3, t3, i3, s3) {
            var r2, n2 = arguments.length, o2 = n2 < 3 ? t3 : null === s3 ? s3 = Object.getOwnPropertyDescriptor(t3, i3) : s3;
            if ("object" == typeof Reflect && "function" == typeof Reflect.decorate) o2 = Reflect.decorate(e3, t3, i3, s3);
            else for (var a2 = e3.length - 1; a2 >= 0; a2--) (r2 = e3[a2]) && (o2 = (n2 < 3 ? r2(o2) : n2 > 3 ? r2(t3, i3, o2) : r2(t3, i3)) || o2);
            return n2 > 3 && o2 && Object.defineProperty(t3, i3, o2), o2;
          }, r = this && this.__param || function(e3, t3) {
            return function(i3, s3) {
              t3(i3, s3, e3);
            };
          };
          Object.defineProperty(t2, "__esModule", { value: true }), t2.Viewport = void 0;
          const n = i2(3656), o = i2(4725), a = i2(8460), h = i2(844), c = i2(2585);
          let l = t2.Viewport = class extends h.Disposable {
            constructor(e3, t3, i3, s3, r2, o2, h2, c2) {
              super(), this._viewportElement = e3, this._scrollArea = t3, this._bufferService = i3, this._optionsService = s3, this._charSizeService = r2, this._renderService = o2, this._coreBrowserService = h2, this.scrollBarWidth = 0, this._currentRowHeight = 0, this._currentDeviceCellHeight = 0, this._lastRecordedBufferLength = 0, this._lastRecordedViewportHeight = 0, this._lastRecordedBufferHeight = 0, this._lastTouchY = 0, this._lastScrollTop = 0, this._wheelPartialScroll = 0, this._refreshAnimationFrame = null, this._ignoreNextScrollEvent = false, this._smoothScrollState = { startTime: 0, origin: -1, target: -1 }, this._onRequestScrollLines = this.register(new a.EventEmitter()), this.onRequestScrollLines = this._onRequestScrollLines.event, this.scrollBarWidth = this._viewportElement.offsetWidth - this._scrollArea.offsetWidth || 15, this.register((0, n.addDisposableDomListener)(this._viewportElement, "scroll", this._handleScroll.bind(this))), this._activeBuffer = this._bufferService.buffer, this.register(this._bufferService.buffers.onBufferActivate(((e4) => this._activeBuffer = e4.activeBuffer))), this._renderDimensions = this._renderService.dimensions, this.register(this._renderService.onDimensionsChange(((e4) => this._renderDimensions = e4))), this._handleThemeChange(c2.colors), this.register(c2.onChangeColors(((e4) => this._handleThemeChange(e4)))), this.register(this._optionsService.onSpecificOptionChange("scrollback", (() => this.syncScrollArea()))), setTimeout((() => this.syncScrollArea()));
            }
            _handleThemeChange(e3) {
              this._viewportElement.style.backgroundColor = e3.background.css;
            }
            reset() {
              this._currentRowHeight = 0, this._currentDeviceCellHeight = 0, this._lastRecordedBufferLength = 0, this._lastRecordedViewportHeight = 0, this._lastRecordedBufferHeight = 0, this._lastTouchY = 0, this._lastScrollTop = 0, this._coreBrowserService.window.requestAnimationFrame((() => this.syncScrollArea()));
            }
            _refresh(e3) {
              if (e3) return this._innerRefresh(), void (null !== this._refreshAnimationFrame && this._coreBrowserService.window.cancelAnimationFrame(this._refreshAnimationFrame));
              null === this._refreshAnimationFrame && (this._refreshAnimationFrame = this._coreBrowserService.window.requestAnimationFrame((() => this._innerRefresh())));
            }
            _innerRefresh() {
              if (this._charSizeService.height > 0) {
                this._currentRowHeight = this._renderDimensions.device.cell.height / this._coreBrowserService.dpr, this._currentDeviceCellHeight = this._renderDimensions.device.cell.height, this._lastRecordedViewportHeight = this._viewportElement.offsetHeight;
                const e4 = Math.round(this._currentRowHeight * this._lastRecordedBufferLength) + (this._lastRecordedViewportHeight - this._renderDimensions.css.canvas.height);
                this._lastRecordedBufferHeight !== e4 && (this._lastRecordedBufferHeight = e4, this._scrollArea.style.height = this._lastRecordedBufferHeight + "px");
              }
              const e3 = this._bufferService.buffer.ydisp * this._currentRowHeight;
              this._viewportElement.scrollTop !== e3 && (this._ignoreNextScrollEvent = true, this._viewportElement.scrollTop = e3), this._refreshAnimationFrame = null;
            }
            syncScrollArea(e3 = false) {
              if (this._lastRecordedBufferLength !== this._bufferService.buffer.lines.length) return this._lastRecordedBufferLength = this._bufferService.buffer.lines.length, void this._refresh(e3);
              this._lastRecordedViewportHeight === this._renderService.dimensions.css.canvas.height && this._lastScrollTop === this._activeBuffer.ydisp * this._currentRowHeight && this._renderDimensions.device.cell.height === this._currentDeviceCellHeight || this._refresh(e3);
            }
            _handleScroll(e3) {
              if (this._lastScrollTop = this._viewportElement.scrollTop, !this._viewportElement.offsetParent) return;
              if (this._ignoreNextScrollEvent) return this._ignoreNextScrollEvent = false, void this._onRequestScrollLines.fire({ amount: 0, suppressScrollEvent: true });
              const t3 = Math.round(this._lastScrollTop / this._currentRowHeight) - this._bufferService.buffer.ydisp;
              this._onRequestScrollLines.fire({ amount: t3, suppressScrollEvent: true });
            }
            _smoothScroll() {
              if (this._isDisposed || -1 === this._smoothScrollState.origin || -1 === this._smoothScrollState.target) return;
              const e3 = this._smoothScrollPercent();
              this._viewportElement.scrollTop = this._smoothScrollState.origin + Math.round(e3 * (this._smoothScrollState.target - this._smoothScrollState.origin)), e3 < 1 ? this._coreBrowserService.window.requestAnimationFrame((() => this._smoothScroll())) : this._clearSmoothScrollState();
            }
            _smoothScrollPercent() {
              return this._optionsService.rawOptions.smoothScrollDuration && this._smoothScrollState.startTime ? Math.max(Math.min((Date.now() - this._smoothScrollState.startTime) / this._optionsService.rawOptions.smoothScrollDuration, 1), 0) : 1;
            }
            _clearSmoothScrollState() {
              this._smoothScrollState.startTime = 0, this._smoothScrollState.origin = -1, this._smoothScrollState.target = -1;
            }
            _bubbleScroll(e3, t3) {
              const i3 = this._viewportElement.scrollTop + this._lastRecordedViewportHeight;
              return !(t3 < 0 && 0 !== this._viewportElement.scrollTop || t3 > 0 && i3 < this._lastRecordedBufferHeight) || (e3.cancelable && e3.preventDefault(), false);
            }
            handleWheel(e3) {
              const t3 = this._getPixelsScrolled(e3);
              return 0 !== t3 && (this._optionsService.rawOptions.smoothScrollDuration ? (this._smoothScrollState.startTime = Date.now(), this._smoothScrollPercent() < 1 ? (this._smoothScrollState.origin = this._viewportElement.scrollTop, -1 === this._smoothScrollState.target ? this._smoothScrollState.target = this._viewportElement.scrollTop + t3 : this._smoothScrollState.target += t3, this._smoothScrollState.target = Math.max(Math.min(this._smoothScrollState.target, this._viewportElement.scrollHeight), 0), this._smoothScroll()) : this._clearSmoothScrollState()) : this._viewportElement.scrollTop += t3, this._bubbleScroll(e3, t3));
            }
            scrollLines(e3) {
              if (0 !== e3) if (this._optionsService.rawOptions.smoothScrollDuration) {
                const t3 = e3 * this._currentRowHeight;
                this._smoothScrollState.startTime = Date.now(), this._smoothScrollPercent() < 1 ? (this._smoothScrollState.origin = this._viewportElement.scrollTop, this._smoothScrollState.target = this._smoothScrollState.origin + t3, this._smoothScrollState.target = Math.max(Math.min(this._smoothScrollState.target, this._viewportElement.scrollHeight), 0), this._smoothScroll()) : this._clearSmoothScrollState();
              } else this._onRequestScrollLines.fire({ amount: e3, suppressScrollEvent: false });
            }
            _getPixelsScrolled(e3) {
              if (0 === e3.deltaY || e3.shiftKey) return 0;
              let t3 = this._applyScrollModifier(e3.deltaY, e3);
              return e3.deltaMode === WheelEvent.DOM_DELTA_LINE ? t3 *= this._currentRowHeight : e3.deltaMode === WheelEvent.DOM_DELTA_PAGE && (t3 *= this._currentRowHeight * this._bufferService.rows), t3;
            }
            getBufferElements(e3, t3) {
              let i3, s3 = "";
              const r2 = [], n2 = t3 ?? this._bufferService.buffer.lines.length, o2 = this._bufferService.buffer.lines;
              for (let t4 = e3; t4 < n2; t4++) {
                const e4 = o2.get(t4);
                if (!e4) continue;
                const n3 = o2.get(t4 + 1)?.isWrapped;
                if (s3 += e4.translateToString(!n3), !n3 || t4 === o2.length - 1) {
                  const e5 = document.createElement("div");
                  e5.textContent = s3, r2.push(e5), s3.length > 0 && (i3 = e5), s3 = "";
                }
              }
              return { bufferElements: r2, cursorElement: i3 };
            }
            getLinesScrolled(e3) {
              if (0 === e3.deltaY || e3.shiftKey) return 0;
              let t3 = this._applyScrollModifier(e3.deltaY, e3);
              return e3.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? (t3 /= this._currentRowHeight + 0, this._wheelPartialScroll += t3, t3 = Math.floor(Math.abs(this._wheelPartialScroll)) * (this._wheelPartialScroll > 0 ? 1 : -1), this._wheelPartialScroll %= 1) : e3.deltaMode === WheelEvent.DOM_DELTA_PAGE && (t3 *= this._bufferService.rows), t3;
            }
            _applyScrollModifier(e3, t3) {
              const i3 = this._optionsService.rawOptions.fastScrollModifier;
              return "alt" === i3 && t3.altKey || "ctrl" === i3 && t3.ctrlKey || "shift" === i3 && t3.shiftKey ? e3 * this._optionsService.rawOptions.fastScrollSensitivity * this._optionsService.rawOptions.scrollSensitivity : e3 * this._optionsService.rawOptions.scrollSensitivity;
            }
            handleTouchStart(e3) {
              this._lastTouchY = e3.touches[0].pageY;
            }
            handleTouchMove(e3) {
              const t3 = this._lastTouchY - e3.touches[0].pageY;
              return this._lastTouchY = e3.touches[0].pageY, 0 !== t3 && (this._viewportElement.scrollTop += t3, this._bubbleScroll(e3, t3));
            }
          };
          t2.Viewport = l = s2([r(2, c.IBufferService), r(3, c.IOptionsService), r(4, o.ICharSizeService), r(5, o.IRenderService), r(6, o.ICoreBrowserService), r(7, o.IThemeService)], l);
        }, 3107: function(e2, t2, i2) {
          var s2 = this && this.__decorate || function(e3, t3, i3, s3) {
            var r2, n2 = arguments.length, o2 = n2 < 3 ? t3 : null === s3 ? s3 = Object.getOwnPropertyDescriptor(t3, i3) : s3;
            if ("object" == typeof Reflect && "function" == typeof Reflect.decorate) o2 = Reflect.decorate(e3, t3, i3, s3);
            else for (var a2 = e3.length - 1; a2 >= 0; a2--) (r2 = e3[a2]) && (o2 = (n2 < 3 ? r2(o2) : n2 > 3 ? r2(t3, i3, o2) : r2(t3, i3)) || o2);
            return n2 > 3 && o2 && Object.defineProperty(t3, i3, o2), o2;
          }, r = this && this.__param || function(e3, t3) {
            return function(i3, s3) {
              t3(i3, s3, e3);
            };
          };
          Object.defineProperty(t2, "__esModule", { value: true }), t2.BufferDecorationRenderer = void 0;
          const n = i2(4725), o = i2(844), a = i2(2585);
          let h = t2.BufferDecorationRenderer = class extends o.Disposable {
            constructor(e3, t3, i3, s3, r2) {
              super(), this._screenElement = e3, this._bufferService = t3, this._coreBrowserService = i3, this._decorationService = s3, this._renderService = r2, this._decorationElements = /* @__PURE__ */ new Map(), this._altBufferIsActive = false, this._dimensionsChanged = false, this._container = document.createElement("div"), this._container.classList.add("xterm-decoration-container"), this._screenElement.appendChild(this._container), this.register(this._renderService.onRenderedViewportChange((() => this._doRefreshDecorations()))), this.register(this._renderService.onDimensionsChange((() => {
                this._dimensionsChanged = true, this._queueRefresh();
              }))), this.register(this._coreBrowserService.onDprChange((() => this._queueRefresh()))), this.register(this._bufferService.buffers.onBufferActivate((() => {
                this._altBufferIsActive = this._bufferService.buffer === this._bufferService.buffers.alt;
              }))), this.register(this._decorationService.onDecorationRegistered((() => this._queueRefresh()))), this.register(this._decorationService.onDecorationRemoved(((e4) => this._removeDecoration(e4)))), this.register((0, o.toDisposable)((() => {
                this._container.remove(), this._decorationElements.clear();
              })));
            }
            _queueRefresh() {
              void 0 === this._animationFrame && (this._animationFrame = this._renderService.addRefreshCallback((() => {
                this._doRefreshDecorations(), this._animationFrame = void 0;
              })));
            }
            _doRefreshDecorations() {
              for (const e3 of this._decorationService.decorations) this._renderDecoration(e3);
              this._dimensionsChanged = false;
            }
            _renderDecoration(e3) {
              this._refreshStyle(e3), this._dimensionsChanged && this._refreshXPosition(e3);
            }
            _createElement(e3) {
              const t3 = this._coreBrowserService.mainDocument.createElement("div");
              t3.classList.add("xterm-decoration"), t3.classList.toggle("xterm-decoration-top-layer", "top" === e3?.options?.layer), t3.style.width = `${Math.round((e3.options.width || 1) * this._renderService.dimensions.css.cell.width)}px`, t3.style.height = (e3.options.height || 1) * this._renderService.dimensions.css.cell.height + "px", t3.style.top = (e3.marker.line - this._bufferService.buffers.active.ydisp) * this._renderService.dimensions.css.cell.height + "px", t3.style.lineHeight = `${this._renderService.dimensions.css.cell.height}px`;
              const i3 = e3.options.x ?? 0;
              return i3 && i3 > this._bufferService.cols && (t3.style.display = "none"), this._refreshXPosition(e3, t3), t3;
            }
            _refreshStyle(e3) {
              const t3 = e3.marker.line - this._bufferService.buffers.active.ydisp;
              if (t3 < 0 || t3 >= this._bufferService.rows) e3.element && (e3.element.style.display = "none", e3.onRenderEmitter.fire(e3.element));
              else {
                let i3 = this._decorationElements.get(e3);
                i3 || (i3 = this._createElement(e3), e3.element = i3, this._decorationElements.set(e3, i3), this._container.appendChild(i3), e3.onDispose((() => {
                  this._decorationElements.delete(e3), i3.remove();
                }))), i3.style.top = t3 * this._renderService.dimensions.css.cell.height + "px", i3.style.display = this._altBufferIsActive ? "none" : "block", e3.onRenderEmitter.fire(i3);
              }
            }
            _refreshXPosition(e3, t3 = e3.element) {
              if (!t3) return;
              const i3 = e3.options.x ?? 0;
              "right" === (e3.options.anchor || "left") ? t3.style.right = i3 ? i3 * this._renderService.dimensions.css.cell.width + "px" : "" : t3.style.left = i3 ? i3 * this._renderService.dimensions.css.cell.width + "px" : "";
            }
            _removeDecoration(e3) {
              this._decorationElements.get(e3)?.remove(), this._decorationElements.delete(e3), e3.dispose();
            }
          };
          t2.BufferDecorationRenderer = h = s2([r(1, a.IBufferService), r(2, n.ICoreBrowserService), r(3, a.IDecorationService), r(4, n.IRenderService)], h);
        }, 5871: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.ColorZoneStore = void 0, t2.ColorZoneStore = class {
            constructor() {
              this._zones = [], this._zonePool = [], this._zonePoolIndex = 0, this._linePadding = { full: 0, left: 0, center: 0, right: 0 };
            }
            get zones() {
              return this._zonePool.length = Math.min(this._zonePool.length, this._zones.length), this._zones;
            }
            clear() {
              this._zones.length = 0, this._zonePoolIndex = 0;
            }
            addDecoration(e3) {
              if (e3.options.overviewRulerOptions) {
                for (const t3 of this._zones) if (t3.color === e3.options.overviewRulerOptions.color && t3.position === e3.options.overviewRulerOptions.position) {
                  if (this._lineIntersectsZone(t3, e3.marker.line)) return;
                  if (this._lineAdjacentToZone(t3, e3.marker.line, e3.options.overviewRulerOptions.position)) return void this._addLineToZone(t3, e3.marker.line);
                }
                if (this._zonePoolIndex < this._zonePool.length) return this._zonePool[this._zonePoolIndex].color = e3.options.overviewRulerOptions.color, this._zonePool[this._zonePoolIndex].position = e3.options.overviewRulerOptions.position, this._zonePool[this._zonePoolIndex].startBufferLine = e3.marker.line, this._zonePool[this._zonePoolIndex].endBufferLine = e3.marker.line, void this._zones.push(this._zonePool[this._zonePoolIndex++]);
                this._zones.push({ color: e3.options.overviewRulerOptions.color, position: e3.options.overviewRulerOptions.position, startBufferLine: e3.marker.line, endBufferLine: e3.marker.line }), this._zonePool.push(this._zones[this._zones.length - 1]), this._zonePoolIndex++;
              }
            }
            setPadding(e3) {
              this._linePadding = e3;
            }
            _lineIntersectsZone(e3, t3) {
              return t3 >= e3.startBufferLine && t3 <= e3.endBufferLine;
            }
            _lineAdjacentToZone(e3, t3, i2) {
              return t3 >= e3.startBufferLine - this._linePadding[i2 || "full"] && t3 <= e3.endBufferLine + this._linePadding[i2 || "full"];
            }
            _addLineToZone(e3, t3) {
              e3.startBufferLine = Math.min(e3.startBufferLine, t3), e3.endBufferLine = Math.max(e3.endBufferLine, t3);
            }
          };
        }, 5744: function(e2, t2, i2) {
          var s2 = this && this.__decorate || function(e3, t3, i3, s3) {
            var r2, n2 = arguments.length, o2 = n2 < 3 ? t3 : null === s3 ? s3 = Object.getOwnPropertyDescriptor(t3, i3) : s3;
            if ("object" == typeof Reflect && "function" == typeof Reflect.decorate) o2 = Reflect.decorate(e3, t3, i3, s3);
            else for (var a2 = e3.length - 1; a2 >= 0; a2--) (r2 = e3[a2]) && (o2 = (n2 < 3 ? r2(o2) : n2 > 3 ? r2(t3, i3, o2) : r2(t3, i3)) || o2);
            return n2 > 3 && o2 && Object.defineProperty(t3, i3, o2), o2;
          }, r = this && this.__param || function(e3, t3) {
            return function(i3, s3) {
              t3(i3, s3, e3);
            };
          };
          Object.defineProperty(t2, "__esModule", { value: true }), t2.OverviewRulerRenderer = void 0;
          const n = i2(5871), o = i2(4725), a = i2(844), h = i2(2585), c = { full: 0, left: 0, center: 0, right: 0 }, l = { full: 0, left: 0, center: 0, right: 0 }, d = { full: 0, left: 0, center: 0, right: 0 };
          let _ = t2.OverviewRulerRenderer = class extends a.Disposable {
            get _width() {
              return this._optionsService.options.overviewRulerWidth || 0;
            }
            constructor(e3, t3, i3, s3, r2, o2, h2) {
              super(), this._viewportElement = e3, this._screenElement = t3, this._bufferService = i3, this._decorationService = s3, this._renderService = r2, this._optionsService = o2, this._coreBrowserService = h2, this._colorZoneStore = new n.ColorZoneStore(), this._shouldUpdateDimensions = true, this._shouldUpdateAnchor = true, this._lastKnownBufferLength = 0, this._canvas = this._coreBrowserService.mainDocument.createElement("canvas"), this._canvas.classList.add("xterm-decoration-overview-ruler"), this._refreshCanvasDimensions(), this._viewportElement.parentElement?.insertBefore(this._canvas, this._viewportElement);
              const c2 = this._canvas.getContext("2d");
              if (!c2) throw new Error("Ctx cannot be null");
              this._ctx = c2, this._registerDecorationListeners(), this._registerBufferChangeListeners(), this._registerDimensionChangeListeners(), this.register((0, a.toDisposable)((() => {
                this._canvas?.remove();
              })));
            }
            _registerDecorationListeners() {
              this.register(this._decorationService.onDecorationRegistered((() => this._queueRefresh(void 0, true)))), this.register(this._decorationService.onDecorationRemoved((() => this._queueRefresh(void 0, true))));
            }
            _registerBufferChangeListeners() {
              this.register(this._renderService.onRenderedViewportChange((() => this._queueRefresh()))), this.register(this._bufferService.buffers.onBufferActivate((() => {
                this._canvas.style.display = this._bufferService.buffer === this._bufferService.buffers.alt ? "none" : "block";
              }))), this.register(this._bufferService.onScroll((() => {
                this._lastKnownBufferLength !== this._bufferService.buffers.normal.lines.length && (this._refreshDrawHeightConstants(), this._refreshColorZonePadding());
              })));
            }
            _registerDimensionChangeListeners() {
              this.register(this._renderService.onRender((() => {
                this._containerHeight && this._containerHeight === this._screenElement.clientHeight || (this._queueRefresh(true), this._containerHeight = this._screenElement.clientHeight);
              }))), this.register(this._optionsService.onSpecificOptionChange("overviewRulerWidth", (() => this._queueRefresh(true)))), this.register(this._coreBrowserService.onDprChange((() => this._queueRefresh(true)))), this._queueRefresh(true);
            }
            _refreshDrawConstants() {
              const e3 = Math.floor(this._canvas.width / 3), t3 = Math.ceil(this._canvas.width / 3);
              l.full = this._canvas.width, l.left = e3, l.center = t3, l.right = e3, this._refreshDrawHeightConstants(), d.full = 0, d.left = 0, d.center = l.left, d.right = l.left + l.center;
            }
            _refreshDrawHeightConstants() {
              c.full = Math.round(2 * this._coreBrowserService.dpr);
              const e3 = this._canvas.height / this._bufferService.buffer.lines.length, t3 = Math.round(Math.max(Math.min(e3, 12), 6) * this._coreBrowserService.dpr);
              c.left = t3, c.center = t3, c.right = t3;
            }
            _refreshColorZonePadding() {
              this._colorZoneStore.setPadding({ full: Math.floor(this._bufferService.buffers.active.lines.length / (this._canvas.height - 1) * c.full), left: Math.floor(this._bufferService.buffers.active.lines.length / (this._canvas.height - 1) * c.left), center: Math.floor(this._bufferService.buffers.active.lines.length / (this._canvas.height - 1) * c.center), right: Math.floor(this._bufferService.buffers.active.lines.length / (this._canvas.height - 1) * c.right) }), this._lastKnownBufferLength = this._bufferService.buffers.normal.lines.length;
            }
            _refreshCanvasDimensions() {
              this._canvas.style.width = `${this._width}px`, this._canvas.width = Math.round(this._width * this._coreBrowserService.dpr), this._canvas.style.height = `${this._screenElement.clientHeight}px`, this._canvas.height = Math.round(this._screenElement.clientHeight * this._coreBrowserService.dpr), this._refreshDrawConstants(), this._refreshColorZonePadding();
            }
            _refreshDecorations() {
              this._shouldUpdateDimensions && this._refreshCanvasDimensions(), this._ctx.clearRect(0, 0, this._canvas.width, this._canvas.height), this._colorZoneStore.clear();
              for (const e4 of this._decorationService.decorations) this._colorZoneStore.addDecoration(e4);
              this._ctx.lineWidth = 1;
              const e3 = this._colorZoneStore.zones;
              for (const t3 of e3) "full" !== t3.position && this._renderColorZone(t3);
              for (const t3 of e3) "full" === t3.position && this._renderColorZone(t3);
              this._shouldUpdateDimensions = false, this._shouldUpdateAnchor = false;
            }
            _renderColorZone(e3) {
              this._ctx.fillStyle = e3.color, this._ctx.fillRect(d[e3.position || "full"], Math.round((this._canvas.height - 1) * (e3.startBufferLine / this._bufferService.buffers.active.lines.length) - c[e3.position || "full"] / 2), l[e3.position || "full"], Math.round((this._canvas.height - 1) * ((e3.endBufferLine - e3.startBufferLine) / this._bufferService.buffers.active.lines.length) + c[e3.position || "full"]));
            }
            _queueRefresh(e3, t3) {
              this._shouldUpdateDimensions = e3 || this._shouldUpdateDimensions, this._shouldUpdateAnchor = t3 || this._shouldUpdateAnchor, void 0 === this._animationFrame && (this._animationFrame = this._coreBrowserService.window.requestAnimationFrame((() => {
                this._refreshDecorations(), this._animationFrame = void 0;
              })));
            }
          };
          t2.OverviewRulerRenderer = _ = s2([r(2, h.IBufferService), r(3, h.IDecorationService), r(4, o.IRenderService), r(5, h.IOptionsService), r(6, o.ICoreBrowserService)], _);
        }, 2950: function(e2, t2, i2) {
          var s2 = this && this.__decorate || function(e3, t3, i3, s3) {
            var r2, n2 = arguments.length, o2 = n2 < 3 ? t3 : null === s3 ? s3 = Object.getOwnPropertyDescriptor(t3, i3) : s3;
            if ("object" == typeof Reflect && "function" == typeof Reflect.decorate) o2 = Reflect.decorate(e3, t3, i3, s3);
            else for (var a2 = e3.length - 1; a2 >= 0; a2--) (r2 = e3[a2]) && (o2 = (n2 < 3 ? r2(o2) : n2 > 3 ? r2(t3, i3, o2) : r2(t3, i3)) || o2);
            return n2 > 3 && o2 && Object.defineProperty(t3, i3, o2), o2;
          }, r = this && this.__param || function(e3, t3) {
            return function(i3, s3) {
              t3(i3, s3, e3);
            };
          };
          Object.defineProperty(t2, "__esModule", { value: true }), t2.CompositionHelper = void 0;
          const n = i2(4725), o = i2(2585), a = i2(2584);
          let h = t2.CompositionHelper = class {
            get isComposing() {
              return this._isComposing;
            }
            constructor(e3, t3, i3, s3, r2, n2) {
              this._textarea = e3, this._compositionView = t3, this._bufferService = i3, this._optionsService = s3, this._coreService = r2, this._renderService = n2, this._isComposing = false, this._isSendingComposition = false, this._compositionPosition = { start: 0, end: 0 }, this._dataAlreadySent = "";
            }
            compositionstart() {
              this._isComposing = true, this._compositionPosition.start = this._textarea.value.length, this._compositionView.textContent = "", this._dataAlreadySent = "", this._compositionView.classList.add("active");
            }
            compositionupdate(e3) {
              this._compositionView.textContent = e3.data, this.updateCompositionElements(), setTimeout((() => {
                this._compositionPosition.end = this._textarea.value.length;
              }), 0);
            }
            compositionend() {
              this._finalizeComposition(true);
            }
            keydown(e3) {
              if (this._isComposing || this._isSendingComposition) {
                if (229 === e3.keyCode) return false;
                if (16 === e3.keyCode || 17 === e3.keyCode || 18 === e3.keyCode) return false;
                this._finalizeComposition(false);
              }
              return 229 !== e3.keyCode || (this._handleAnyTextareaChanges(), false);
            }
            _finalizeComposition(e3) {
              if (this._compositionView.classList.remove("active"), this._isComposing = false, e3) {
                const e4 = { start: this._compositionPosition.start, end: this._compositionPosition.end };
                this._isSendingComposition = true, setTimeout((() => {
                  if (this._isSendingComposition) {
                    let t3;
                    this._isSendingComposition = false, e4.start += this._dataAlreadySent.length, t3 = this._isComposing ? this._textarea.value.substring(e4.start, e4.end) : this._textarea.value.substring(e4.start), t3.length > 0 && this._coreService.triggerDataEvent(t3, true);
                  }
                }), 0);
              } else {
                this._isSendingComposition = false;
                const e4 = this._textarea.value.substring(this._compositionPosition.start, this._compositionPosition.end);
                this._coreService.triggerDataEvent(e4, true);
              }
            }
            _handleAnyTextareaChanges() {
              const e3 = this._textarea.value;
              setTimeout((() => {
                if (!this._isComposing) {
                  const t3 = this._textarea.value, i3 = t3.replace(e3, "");
                  this._dataAlreadySent = i3, t3.length > e3.length ? this._coreService.triggerDataEvent(i3, true) : t3.length < e3.length ? this._coreService.triggerDataEvent(`${a.C0.DEL}`, true) : t3.length === e3.length && t3 !== e3 && this._coreService.triggerDataEvent(t3, true);
                }
              }), 0);
            }
            updateCompositionElements(e3) {
              if (this._isComposing) {
                if (this._bufferService.buffer.isCursorInViewport) {
                  const e4 = Math.min(this._bufferService.buffer.x, this._bufferService.cols - 1), t3 = this._renderService.dimensions.css.cell.height, i3 = this._bufferService.buffer.y * this._renderService.dimensions.css.cell.height, s3 = e4 * this._renderService.dimensions.css.cell.width;
                  this._compositionView.style.left = s3 + "px", this._compositionView.style.top = i3 + "px", this._compositionView.style.height = t3 + "px", this._compositionView.style.lineHeight = t3 + "px", this._compositionView.style.fontFamily = this._optionsService.rawOptions.fontFamily, this._compositionView.style.fontSize = this._optionsService.rawOptions.fontSize + "px";
                  const r2 = this._compositionView.getBoundingClientRect();
                  this._textarea.style.left = s3 + "px", this._textarea.style.top = i3 + "px", this._textarea.style.width = Math.max(r2.width, 1) + "px", this._textarea.style.height = Math.max(r2.height, 1) + "px", this._textarea.style.lineHeight = r2.height + "px";
                }
                e3 || setTimeout((() => this.updateCompositionElements(true)), 0);
              }
            }
          };
          t2.CompositionHelper = h = s2([r(2, o.IBufferService), r(3, o.IOptionsService), r(4, o.ICoreService), r(5, n.IRenderService)], h);
        }, 9806: (e2, t2) => {
          function i2(e3, t3, i3) {
            const s2 = i3.getBoundingClientRect(), r = e3.getComputedStyle(i3), n = parseInt(r.getPropertyValue("padding-left")), o = parseInt(r.getPropertyValue("padding-top"));
            return [t3.clientX - s2.left - n, t3.clientY - s2.top - o];
          }
          Object.defineProperty(t2, "__esModule", { value: true }), t2.getCoords = t2.getCoordsRelativeToElement = void 0, t2.getCoordsRelativeToElement = i2, t2.getCoords = function(e3, t3, s2, r, n, o, a, h, c) {
            if (!o) return;
            const l = i2(e3, t3, s2);
            return l ? (l[0] = Math.ceil((l[0] + (c ? a / 2 : 0)) / a), l[1] = Math.ceil(l[1] / h), l[0] = Math.min(Math.max(l[0], 1), r + (c ? 1 : 0)), l[1] = Math.min(Math.max(l[1], 1), n), l) : void 0;
          };
        }, 9504: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.moveToCellSequence = void 0;
          const s2 = i2(2584);
          function r(e3, t3, i3, s3) {
            const r2 = e3 - n(e3, i3), a2 = t3 - n(t3, i3), l = Math.abs(r2 - a2) - (function(e4, t4, i4) {
              let s4 = 0;
              const r3 = e4 - n(e4, i4), a3 = t4 - n(t4, i4);
              for (let n2 = 0; n2 < Math.abs(r3 - a3); n2++) {
                const a4 = "A" === o(e4, t4) ? -1 : 1, h2 = i4.buffer.lines.get(r3 + a4 * n2);
                h2?.isWrapped && s4++;
              }
              return s4;
            })(e3, t3, i3);
            return c(l, h(o(e3, t3), s3));
          }
          function n(e3, t3) {
            let i3 = 0, s3 = t3.buffer.lines.get(e3), r2 = s3?.isWrapped;
            for (; r2 && e3 >= 0 && e3 < t3.rows; ) i3++, s3 = t3.buffer.lines.get(--e3), r2 = s3?.isWrapped;
            return i3;
          }
          function o(e3, t3) {
            return e3 > t3 ? "A" : "B";
          }
          function a(e3, t3, i3, s3, r2, n2) {
            let o2 = e3, a2 = t3, h2 = "";
            for (; o2 !== i3 || a2 !== s3; ) o2 += r2 ? 1 : -1, r2 && o2 > n2.cols - 1 ? (h2 += n2.buffer.translateBufferLineToString(a2, false, e3, o2), o2 = 0, e3 = 0, a2++) : !r2 && o2 < 0 && (h2 += n2.buffer.translateBufferLineToString(a2, false, 0, e3 + 1), o2 = n2.cols - 1, e3 = o2, a2--);
            return h2 + n2.buffer.translateBufferLineToString(a2, false, e3, o2);
          }
          function h(e3, t3) {
            const i3 = t3 ? "O" : "[";
            return s2.C0.ESC + i3 + e3;
          }
          function c(e3, t3) {
            e3 = Math.floor(e3);
            let i3 = "";
            for (let s3 = 0; s3 < e3; s3++) i3 += t3;
            return i3;
          }
          t2.moveToCellSequence = function(e3, t3, i3, s3) {
            const o2 = i3.buffer.x, l = i3.buffer.y;
            if (!i3.buffer.hasScrollback) return (function(e4, t4, i4, s4, o3, l2) {
              return 0 === r(t4, s4, o3, l2).length ? "" : c(a(e4, t4, e4, t4 - n(t4, o3), false, o3).length, h("D", l2));
            })(o2, l, 0, t3, i3, s3) + r(l, t3, i3, s3) + (function(e4, t4, i4, s4, o3, l2) {
              let d2;
              d2 = r(t4, s4, o3, l2).length > 0 ? s4 - n(s4, o3) : t4;
              const _2 = s4, u = (function(e5, t5, i5, s5, o4, a2) {
                let h2;
                return h2 = r(i5, s5, o4, a2).length > 0 ? s5 - n(s5, o4) : t5, e5 < i5 && h2 <= s5 || e5 >= i5 && h2 < s5 ? "C" : "D";
              })(e4, t4, i4, s4, o3, l2);
              return c(a(e4, d2, i4, _2, "C" === u, o3).length, h(u, l2));
            })(o2, l, e3, t3, i3, s3);
            let d;
            if (l === t3) return d = o2 > e3 ? "D" : "C", c(Math.abs(o2 - e3), h(d, s3));
            d = l > t3 ? "D" : "C";
            const _ = Math.abs(l - t3);
            return c((function(e4, t4) {
              return t4.cols - e4;
            })(l > t3 ? e3 : o2, i3) + (_ - 1) * i3.cols + 1 + ((l > t3 ? o2 : e3) - 1), h(d, s3));
          };
        }, 1296: function(e2, t2, i2) {
          var s2 = this && this.__decorate || function(e3, t3, i3, s3) {
            var r2, n2 = arguments.length, o2 = n2 < 3 ? t3 : null === s3 ? s3 = Object.getOwnPropertyDescriptor(t3, i3) : s3;
            if ("object" == typeof Reflect && "function" == typeof Reflect.decorate) o2 = Reflect.decorate(e3, t3, i3, s3);
            else for (var a2 = e3.length - 1; a2 >= 0; a2--) (r2 = e3[a2]) && (o2 = (n2 < 3 ? r2(o2) : n2 > 3 ? r2(t3, i3, o2) : r2(t3, i3)) || o2);
            return n2 > 3 && o2 && Object.defineProperty(t3, i3, o2), o2;
          }, r = this && this.__param || function(e3, t3) {
            return function(i3, s3) {
              t3(i3, s3, e3);
            };
          };
          Object.defineProperty(t2, "__esModule", { value: true }), t2.DomRenderer = void 0;
          const n = i2(3787), o = i2(2550), a = i2(2223), h = i2(6171), c = i2(6052), l = i2(4725), d = i2(8055), _ = i2(8460), u = i2(844), f = i2(2585), v = "xterm-dom-renderer-owner-", p = "xterm-rows", g = "xterm-fg-", m = "xterm-bg-", S = "xterm-focus", C = "xterm-selection";
          let b = 1, w = t2.DomRenderer = class extends u.Disposable {
            constructor(e3, t3, i3, s3, r2, a2, l2, d2, f2, g2, m2, S2, w2) {
              super(), this._terminal = e3, this._document = t3, this._element = i3, this._screenElement = s3, this._viewportElement = r2, this._helperContainer = a2, this._linkifier2 = l2, this._charSizeService = f2, this._optionsService = g2, this._bufferService = m2, this._coreBrowserService = S2, this._themeService = w2, this._terminalClass = b++, this._rowElements = [], this._selectionRenderModel = (0, c.createSelectionRenderModel)(), this.onRequestRedraw = this.register(new _.EventEmitter()).event, this._rowContainer = this._document.createElement("div"), this._rowContainer.classList.add(p), this._rowContainer.style.lineHeight = "normal", this._rowContainer.setAttribute("aria-hidden", "true"), this._refreshRowElements(this._bufferService.cols, this._bufferService.rows), this._selectionContainer = this._document.createElement("div"), this._selectionContainer.classList.add(C), this._selectionContainer.setAttribute("aria-hidden", "true"), this.dimensions = (0, h.createRenderDimensions)(), this._updateDimensions(), this.register(this._optionsService.onOptionChange((() => this._handleOptionsChanged()))), this.register(this._themeService.onChangeColors(((e4) => this._injectCss(e4)))), this._injectCss(this._themeService.colors), this._rowFactory = d2.createInstance(n.DomRendererRowFactory, document), this._element.classList.add(v + this._terminalClass), this._screenElement.appendChild(this._rowContainer), this._screenElement.appendChild(this._selectionContainer), this.register(this._linkifier2.onShowLinkUnderline(((e4) => this._handleLinkHover(e4)))), this.register(this._linkifier2.onHideLinkUnderline(((e4) => this._handleLinkLeave(e4)))), this.register((0, u.toDisposable)((() => {
                this._element.classList.remove(v + this._terminalClass), this._rowContainer.remove(), this._selectionContainer.remove(), this._widthCache.dispose(), this._themeStyleElement.remove(), this._dimensionsStyleElement.remove();
              }))), this._widthCache = new o.WidthCache(this._document, this._helperContainer), this._widthCache.setFont(this._optionsService.rawOptions.fontFamily, this._optionsService.rawOptions.fontSize, this._optionsService.rawOptions.fontWeight, this._optionsService.rawOptions.fontWeightBold), this._setDefaultSpacing();
            }
            _updateDimensions() {
              const e3 = this._coreBrowserService.dpr;
              this.dimensions.device.char.width = this._charSizeService.width * e3, this.dimensions.device.char.height = Math.ceil(this._charSizeService.height * e3), this.dimensions.device.cell.width = this.dimensions.device.char.width + Math.round(this._optionsService.rawOptions.letterSpacing), this.dimensions.device.cell.height = Math.floor(this.dimensions.device.char.height * this._optionsService.rawOptions.lineHeight), this.dimensions.device.char.left = 0, this.dimensions.device.char.top = 0, this.dimensions.device.canvas.width = this.dimensions.device.cell.width * this._bufferService.cols, this.dimensions.device.canvas.height = this.dimensions.device.cell.height * this._bufferService.rows, this.dimensions.css.canvas.width = Math.round(this.dimensions.device.canvas.width / e3), this.dimensions.css.canvas.height = Math.round(this.dimensions.device.canvas.height / e3), this.dimensions.css.cell.width = this.dimensions.css.canvas.width / this._bufferService.cols, this.dimensions.css.cell.height = this.dimensions.css.canvas.height / this._bufferService.rows;
              for (const e4 of this._rowElements) e4.style.width = `${this.dimensions.css.canvas.width}px`, e4.style.height = `${this.dimensions.css.cell.height}px`, e4.style.lineHeight = `${this.dimensions.css.cell.height}px`, e4.style.overflow = "hidden";
              this._dimensionsStyleElement || (this._dimensionsStyleElement = this._document.createElement("style"), this._screenElement.appendChild(this._dimensionsStyleElement));
              const t3 = `${this._terminalSelector} .${p} span { display: inline-block; height: 100%; vertical-align: top;}`;
              this._dimensionsStyleElement.textContent = t3, this._selectionContainer.style.height = this._viewportElement.style.height, this._screenElement.style.width = `${this.dimensions.css.canvas.width}px`, this._screenElement.style.height = `${this.dimensions.css.canvas.height}px`;
            }
            _injectCss(e3) {
              this._themeStyleElement || (this._themeStyleElement = this._document.createElement("style"), this._screenElement.appendChild(this._themeStyleElement));
              let t3 = `${this._terminalSelector} .${p} { color: ${e3.foreground.css}; font-family: ${this._optionsService.rawOptions.fontFamily}; font-size: ${this._optionsService.rawOptions.fontSize}px; font-kerning: none; white-space: pre}`;
              t3 += `${this._terminalSelector} .${p} .xterm-dim { color: ${d.color.multiplyOpacity(e3.foreground, 0.5).css};}`, t3 += `${this._terminalSelector} span:not(.xterm-bold) { font-weight: ${this._optionsService.rawOptions.fontWeight};}${this._terminalSelector} span.xterm-bold { font-weight: ${this._optionsService.rawOptions.fontWeightBold};}${this._terminalSelector} span.xterm-italic { font-style: italic;}`;
              const i3 = `blink_underline_${this._terminalClass}`, s3 = `blink_bar_${this._terminalClass}`, r2 = `blink_block_${this._terminalClass}`;
              t3 += `@keyframes ${i3} { 50% {  border-bottom-style: hidden; }}`, t3 += `@keyframes ${s3} { 50% {  box-shadow: none; }}`, t3 += `@keyframes ${r2} { 0% {  background-color: ${e3.cursor.css};  color: ${e3.cursorAccent.css}; } 50% {  background-color: inherit;  color: ${e3.cursor.css}; }}`, t3 += `${this._terminalSelector} .${p}.${S} .xterm-cursor.xterm-cursor-blink.xterm-cursor-underline { animation: ${i3} 1s step-end infinite;}${this._terminalSelector} .${p}.${S} .xterm-cursor.xterm-cursor-blink.xterm-cursor-bar { animation: ${s3} 1s step-end infinite;}${this._terminalSelector} .${p}.${S} .xterm-cursor.xterm-cursor-blink.xterm-cursor-block { animation: ${r2} 1s step-end infinite;}${this._terminalSelector} .${p} .xterm-cursor.xterm-cursor-block { background-color: ${e3.cursor.css}; color: ${e3.cursorAccent.css};}${this._terminalSelector} .${p} .xterm-cursor.xterm-cursor-block:not(.xterm-cursor-blink) { background-color: ${e3.cursor.css} !important; color: ${e3.cursorAccent.css} !important;}${this._terminalSelector} .${p} .xterm-cursor.xterm-cursor-outline { outline: 1px solid ${e3.cursor.css}; outline-offset: -1px;}${this._terminalSelector} .${p} .xterm-cursor.xterm-cursor-bar { box-shadow: ${this._optionsService.rawOptions.cursorWidth}px 0 0 ${e3.cursor.css} inset;}${this._terminalSelector} .${p} .xterm-cursor.xterm-cursor-underline { border-bottom: 1px ${e3.cursor.css}; border-bottom-style: solid; height: calc(100% - 1px);}`, t3 += `${this._terminalSelector} .${C} { position: absolute; top: 0; left: 0; z-index: 1; pointer-events: none;}${this._terminalSelector}.focus .${C} div { position: absolute; background-color: ${e3.selectionBackgroundOpaque.css};}${this._terminalSelector} .${C} div { position: absolute; background-color: ${e3.selectionInactiveBackgroundOpaque.css};}`;
              for (const [i4, s4] of e3.ansi.entries()) t3 += `${this._terminalSelector} .${g}${i4} { color: ${s4.css}; }${this._terminalSelector} .${g}${i4}.xterm-dim { color: ${d.color.multiplyOpacity(s4, 0.5).css}; }${this._terminalSelector} .${m}${i4} { background-color: ${s4.css}; }`;
              t3 += `${this._terminalSelector} .${g}${a.INVERTED_DEFAULT_COLOR} { color: ${d.color.opaque(e3.background).css}; }${this._terminalSelector} .${g}${a.INVERTED_DEFAULT_COLOR}.xterm-dim { color: ${d.color.multiplyOpacity(d.color.opaque(e3.background), 0.5).css}; }${this._terminalSelector} .${m}${a.INVERTED_DEFAULT_COLOR} { background-color: ${e3.foreground.css}; }`, this._themeStyleElement.textContent = t3;
            }
            _setDefaultSpacing() {
              const e3 = this.dimensions.css.cell.width - this._widthCache.get("W", false, false);
              this._rowContainer.style.letterSpacing = `${e3}px`, this._rowFactory.defaultSpacing = e3;
            }
            handleDevicePixelRatioChange() {
              this._updateDimensions(), this._widthCache.clear(), this._setDefaultSpacing();
            }
            _refreshRowElements(e3, t3) {
              for (let e4 = this._rowElements.length; e4 <= t3; e4++) {
                const e5 = this._document.createElement("div");
                this._rowContainer.appendChild(e5), this._rowElements.push(e5);
              }
              for (; this._rowElements.length > t3; ) this._rowContainer.removeChild(this._rowElements.pop());
            }
            handleResize(e3, t3) {
              this._refreshRowElements(e3, t3), this._updateDimensions(), this.handleSelectionChanged(this._selectionRenderModel.selectionStart, this._selectionRenderModel.selectionEnd, this._selectionRenderModel.columnSelectMode);
            }
            handleCharSizeChanged() {
              this._updateDimensions(), this._widthCache.clear(), this._setDefaultSpacing();
            }
            handleBlur() {
              this._rowContainer.classList.remove(S), this.renderRows(0, this._bufferService.rows - 1);
            }
            handleFocus() {
              this._rowContainer.classList.add(S), this.renderRows(this._bufferService.buffer.y, this._bufferService.buffer.y);
            }
            handleSelectionChanged(e3, t3, i3) {
              if (this._selectionContainer.replaceChildren(), this._rowFactory.handleSelectionChanged(e3, t3, i3), this.renderRows(0, this._bufferService.rows - 1), !e3 || !t3) return;
              this._selectionRenderModel.update(this._terminal, e3, t3, i3);
              const s3 = this._selectionRenderModel.viewportStartRow, r2 = this._selectionRenderModel.viewportEndRow, n2 = this._selectionRenderModel.viewportCappedStartRow, o2 = this._selectionRenderModel.viewportCappedEndRow;
              if (n2 >= this._bufferService.rows || o2 < 0) return;
              const a2 = this._document.createDocumentFragment();
              if (i3) {
                const i4 = e3[0] > t3[0];
                a2.appendChild(this._createSelectionElement(n2, i4 ? t3[0] : e3[0], i4 ? e3[0] : t3[0], o2 - n2 + 1));
              } else {
                const i4 = s3 === n2 ? e3[0] : 0, h2 = n2 === r2 ? t3[0] : this._bufferService.cols;
                a2.appendChild(this._createSelectionElement(n2, i4, h2));
                const c2 = o2 - n2 - 1;
                if (a2.appendChild(this._createSelectionElement(n2 + 1, 0, this._bufferService.cols, c2)), n2 !== o2) {
                  const e4 = r2 === o2 ? t3[0] : this._bufferService.cols;
                  a2.appendChild(this._createSelectionElement(o2, 0, e4));
                }
              }
              this._selectionContainer.appendChild(a2);
            }
            _createSelectionElement(e3, t3, i3, s3 = 1) {
              const r2 = this._document.createElement("div"), n2 = t3 * this.dimensions.css.cell.width;
              let o2 = this.dimensions.css.cell.width * (i3 - t3);
              return n2 + o2 > this.dimensions.css.canvas.width && (o2 = this.dimensions.css.canvas.width - n2), r2.style.height = s3 * this.dimensions.css.cell.height + "px", r2.style.top = e3 * this.dimensions.css.cell.height + "px", r2.style.left = `${n2}px`, r2.style.width = `${o2}px`, r2;
            }
            handleCursorMove() {
            }
            _handleOptionsChanged() {
              this._updateDimensions(), this._injectCss(this._themeService.colors), this._widthCache.setFont(this._optionsService.rawOptions.fontFamily, this._optionsService.rawOptions.fontSize, this._optionsService.rawOptions.fontWeight, this._optionsService.rawOptions.fontWeightBold), this._setDefaultSpacing();
            }
            clear() {
              for (const e3 of this._rowElements) e3.replaceChildren();
            }
            renderRows(e3, t3) {
              const i3 = this._bufferService.buffer, s3 = i3.ybase + i3.y, r2 = Math.min(i3.x, this._bufferService.cols - 1), n2 = this._optionsService.rawOptions.cursorBlink, o2 = this._optionsService.rawOptions.cursorStyle, a2 = this._optionsService.rawOptions.cursorInactiveStyle;
              for (let h2 = e3; h2 <= t3; h2++) {
                const e4 = h2 + i3.ydisp, t4 = this._rowElements[h2], c2 = i3.lines.get(e4);
                if (!t4 || !c2) break;
                t4.replaceChildren(...this._rowFactory.createRow(c2, e4, e4 === s3, o2, a2, r2, n2, this.dimensions.css.cell.width, this._widthCache, -1, -1));
              }
            }
            get _terminalSelector() {
              return `.${v}${this._terminalClass}`;
            }
            _handleLinkHover(e3) {
              this._setCellUnderline(e3.x1, e3.x2, e3.y1, e3.y2, e3.cols, true);
            }
            _handleLinkLeave(e3) {
              this._setCellUnderline(e3.x1, e3.x2, e3.y1, e3.y2, e3.cols, false);
            }
            _setCellUnderline(e3, t3, i3, s3, r2, n2) {
              i3 < 0 && (e3 = 0), s3 < 0 && (t3 = 0);
              const o2 = this._bufferService.rows - 1;
              i3 = Math.max(Math.min(i3, o2), 0), s3 = Math.max(Math.min(s3, o2), 0), r2 = Math.min(r2, this._bufferService.cols);
              const a2 = this._bufferService.buffer, h2 = a2.ybase + a2.y, c2 = Math.min(a2.x, r2 - 1), l2 = this._optionsService.rawOptions.cursorBlink, d2 = this._optionsService.rawOptions.cursorStyle, _2 = this._optionsService.rawOptions.cursorInactiveStyle;
              for (let o3 = i3; o3 <= s3; ++o3) {
                const u2 = o3 + a2.ydisp, f2 = this._rowElements[o3], v2 = a2.lines.get(u2);
                if (!f2 || !v2) break;
                f2.replaceChildren(...this._rowFactory.createRow(v2, u2, u2 === h2, d2, _2, c2, l2, this.dimensions.css.cell.width, this._widthCache, n2 ? o3 === i3 ? e3 : 0 : -1, n2 ? (o3 === s3 ? t3 : r2) - 1 : -1));
              }
            }
          };
          t2.DomRenderer = w = s2([r(7, f.IInstantiationService), r(8, l.ICharSizeService), r(9, f.IOptionsService), r(10, f.IBufferService), r(11, l.ICoreBrowserService), r(12, l.IThemeService)], w);
        }, 3787: function(e2, t2, i2) {
          var s2 = this && this.__decorate || function(e3, t3, i3, s3) {
            var r2, n2 = arguments.length, o2 = n2 < 3 ? t3 : null === s3 ? s3 = Object.getOwnPropertyDescriptor(t3, i3) : s3;
            if ("object" == typeof Reflect && "function" == typeof Reflect.decorate) o2 = Reflect.decorate(e3, t3, i3, s3);
            else for (var a2 = e3.length - 1; a2 >= 0; a2--) (r2 = e3[a2]) && (o2 = (n2 < 3 ? r2(o2) : n2 > 3 ? r2(t3, i3, o2) : r2(t3, i3)) || o2);
            return n2 > 3 && o2 && Object.defineProperty(t3, i3, o2), o2;
          }, r = this && this.__param || function(e3, t3) {
            return function(i3, s3) {
              t3(i3, s3, e3);
            };
          };
          Object.defineProperty(t2, "__esModule", { value: true }), t2.DomRendererRowFactory = void 0;
          const n = i2(2223), o = i2(643), a = i2(511), h = i2(2585), c = i2(8055), l = i2(4725), d = i2(4269), _ = i2(6171), u = i2(3734);
          let f = t2.DomRendererRowFactory = class {
            constructor(e3, t3, i3, s3, r2, n2, o2) {
              this._document = e3, this._characterJoinerService = t3, this._optionsService = i3, this._coreBrowserService = s3, this._coreService = r2, this._decorationService = n2, this._themeService = o2, this._workCell = new a.CellData(), this._columnSelectMode = false, this.defaultSpacing = 0;
            }
            handleSelectionChanged(e3, t3, i3) {
              this._selectionStart = e3, this._selectionEnd = t3, this._columnSelectMode = i3;
            }
            createRow(e3, t3, i3, s3, r2, a2, h2, l2, _2, f2, p) {
              const g = [], m = this._characterJoinerService.getJoinedCharacters(t3), S = this._themeService.colors;
              let C, b = e3.getNoBgTrimmedLength();
              i3 && b < a2 + 1 && (b = a2 + 1);
              let w = 0, y = "", E = 0, k = 0, L = 0, D = false, R = 0, x = false, A = 0;
              const B = [], T = -1 !== f2 && -1 !== p;
              for (let M = 0; M < b; M++) {
                e3.loadCell(M, this._workCell);
                let b2 = this._workCell.getWidth();
                if (0 === b2) continue;
                let O = false, P = M, I = this._workCell;
                if (m.length > 0 && M === m[0][0]) {
                  O = true;
                  const t4 = m.shift();
                  I = new d.JoinedCellData(this._workCell, e3.translateToString(true, t4[0], t4[1]), t4[1] - t4[0]), P = t4[1] - 1, b2 = I.getWidth();
                }
                const H = this._isCellInSelection(M, t3), F = i3 && M === a2, W = T && M >= f2 && M <= p;
                let U = false;
                this._decorationService.forEachDecorationAtCell(M, t3, void 0, ((e4) => {
                  U = true;
                }));
                let N = I.getChars() || o.WHITESPACE_CELL_CHAR;
                if (" " === N && (I.isUnderline() || I.isOverline()) && (N = "\xA0"), A = b2 * l2 - _2.get(N, I.isBold(), I.isItalic()), C) {
                  if (w && (H && x || !H && !x && I.bg === E) && (H && x && S.selectionForeground || I.fg === k) && I.extended.ext === L && W === D && A === R && !F && !O && !U) {
                    I.isInvisible() ? y += o.WHITESPACE_CELL_CHAR : y += N, w++;
                    continue;
                  }
                  w && (C.textContent = y), C = this._document.createElement("span"), w = 0, y = "";
                } else C = this._document.createElement("span");
                if (E = I.bg, k = I.fg, L = I.extended.ext, D = W, R = A, x = H, O && a2 >= M && a2 <= P && (a2 = M), !this._coreService.isCursorHidden && F && this._coreService.isCursorInitialized) {
                  if (B.push("xterm-cursor"), this._coreBrowserService.isFocused) h2 && B.push("xterm-cursor-blink"), B.push("bar" === s3 ? "xterm-cursor-bar" : "underline" === s3 ? "xterm-cursor-underline" : "xterm-cursor-block");
                  else if (r2) switch (r2) {
                    case "outline":
                      B.push("xterm-cursor-outline");
                      break;
                    case "block":
                      B.push("xterm-cursor-block");
                      break;
                    case "bar":
                      B.push("xterm-cursor-bar");
                      break;
                    case "underline":
                      B.push("xterm-cursor-underline");
                  }
                }
                if (I.isBold() && B.push("xterm-bold"), I.isItalic() && B.push("xterm-italic"), I.isDim() && B.push("xterm-dim"), y = I.isInvisible() ? o.WHITESPACE_CELL_CHAR : I.getChars() || o.WHITESPACE_CELL_CHAR, I.isUnderline() && (B.push(`xterm-underline-${I.extended.underlineStyle}`), " " === y && (y = "\xA0"), !I.isUnderlineColorDefault())) if (I.isUnderlineColorRGB()) C.style.textDecorationColor = `rgb(${u.AttributeData.toColorRGB(I.getUnderlineColor()).join(",")})`;
                else {
                  let e4 = I.getUnderlineColor();
                  this._optionsService.rawOptions.drawBoldTextInBrightColors && I.isBold() && e4 < 8 && (e4 += 8), C.style.textDecorationColor = S.ansi[e4].css;
                }
                I.isOverline() && (B.push("xterm-overline"), " " === y && (y = "\xA0")), I.isStrikethrough() && B.push("xterm-strikethrough"), W && (C.style.textDecoration = "underline");
                let $ = I.getFgColor(), j = I.getFgColorMode(), z = I.getBgColor(), K = I.getBgColorMode();
                const q = !!I.isInverse();
                if (q) {
                  const e4 = $;
                  $ = z, z = e4;
                  const t4 = j;
                  j = K, K = t4;
                }
                let V, G, X, J = false;
                switch (this._decorationService.forEachDecorationAtCell(M, t3, void 0, ((e4) => {
                  "top" !== e4.options.layer && J || (e4.backgroundColorRGB && (K = 50331648, z = e4.backgroundColorRGB.rgba >> 8 & 16777215, V = e4.backgroundColorRGB), e4.foregroundColorRGB && (j = 50331648, $ = e4.foregroundColorRGB.rgba >> 8 & 16777215, G = e4.foregroundColorRGB), J = "top" === e4.options.layer);
                })), !J && H && (V = this._coreBrowserService.isFocused ? S.selectionBackgroundOpaque : S.selectionInactiveBackgroundOpaque, z = V.rgba >> 8 & 16777215, K = 50331648, J = true, S.selectionForeground && (j = 50331648, $ = S.selectionForeground.rgba >> 8 & 16777215, G = S.selectionForeground)), J && B.push("xterm-decoration-top"), K) {
                  case 16777216:
                  case 33554432:
                    X = S.ansi[z], B.push(`xterm-bg-${z}`);
                    break;
                  case 50331648:
                    X = c.channels.toColor(z >> 16, z >> 8 & 255, 255 & z), this._addStyle(C, `background-color:#${v((z >>> 0).toString(16), "0", 6)}`);
                    break;
                  default:
                    q ? (X = S.foreground, B.push(`xterm-bg-${n.INVERTED_DEFAULT_COLOR}`)) : X = S.background;
                }
                switch (V || I.isDim() && (V = c.color.multiplyOpacity(X, 0.5)), j) {
                  case 16777216:
                  case 33554432:
                    I.isBold() && $ < 8 && this._optionsService.rawOptions.drawBoldTextInBrightColors && ($ += 8), this._applyMinimumContrast(C, X, S.ansi[$], I, V, void 0) || B.push(`xterm-fg-${$}`);
                    break;
                  case 50331648:
                    const e4 = c.channels.toColor($ >> 16 & 255, $ >> 8 & 255, 255 & $);
                    this._applyMinimumContrast(C, X, e4, I, V, G) || this._addStyle(C, `color:#${v($.toString(16), "0", 6)}`);
                    break;
                  default:
                    this._applyMinimumContrast(C, X, S.foreground, I, V, G) || q && B.push(`xterm-fg-${n.INVERTED_DEFAULT_COLOR}`);
                }
                B.length && (C.className = B.join(" "), B.length = 0), F || O || U ? C.textContent = y : w++, A !== this.defaultSpacing && (C.style.letterSpacing = `${A}px`), g.push(C), M = P;
              }
              return C && w && (C.textContent = y), g;
            }
            _applyMinimumContrast(e3, t3, i3, s3, r2, n2) {
              if (1 === this._optionsService.rawOptions.minimumContrastRatio || (0, _.treatGlyphAsBackgroundColor)(s3.getCode())) return false;
              const o2 = this._getContrastCache(s3);
              let a2;
              if (r2 || n2 || (a2 = o2.getColor(t3.rgba, i3.rgba)), void 0 === a2) {
                const e4 = this._optionsService.rawOptions.minimumContrastRatio / (s3.isDim() ? 2 : 1);
                a2 = c.color.ensureContrastRatio(r2 || t3, n2 || i3, e4), o2.setColor((r2 || t3).rgba, (n2 || i3).rgba, a2 ?? null);
              }
              return !!a2 && (this._addStyle(e3, `color:${a2.css}`), true);
            }
            _getContrastCache(e3) {
              return e3.isDim() ? this._themeService.colors.halfContrastCache : this._themeService.colors.contrastCache;
            }
            _addStyle(e3, t3) {
              e3.setAttribute("style", `${e3.getAttribute("style") || ""}${t3};`);
            }
            _isCellInSelection(e3, t3) {
              const i3 = this._selectionStart, s3 = this._selectionEnd;
              return !(!i3 || !s3) && (this._columnSelectMode ? i3[0] <= s3[0] ? e3 >= i3[0] && t3 >= i3[1] && e3 < s3[0] && t3 <= s3[1] : e3 < i3[0] && t3 >= i3[1] && e3 >= s3[0] && t3 <= s3[1] : t3 > i3[1] && t3 < s3[1] || i3[1] === s3[1] && t3 === i3[1] && e3 >= i3[0] && e3 < s3[0] || i3[1] < s3[1] && t3 === s3[1] && e3 < s3[0] || i3[1] < s3[1] && t3 === i3[1] && e3 >= i3[0]);
            }
          };
          function v(e3, t3, i3) {
            for (; e3.length < i3; ) e3 = t3 + e3;
            return e3;
          }
          t2.DomRendererRowFactory = f = s2([r(1, l.ICharacterJoinerService), r(2, h.IOptionsService), r(3, l.ICoreBrowserService), r(4, h.ICoreService), r(5, h.IDecorationService), r(6, l.IThemeService)], f);
        }, 2550: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.WidthCache = void 0, t2.WidthCache = class {
            constructor(e3, t3) {
              this._flat = new Float32Array(256), this._font = "", this._fontSize = 0, this._weight = "normal", this._weightBold = "bold", this._measureElements = [], this._container = e3.createElement("div"), this._container.classList.add("xterm-width-cache-measure-container"), this._container.setAttribute("aria-hidden", "true"), this._container.style.whiteSpace = "pre", this._container.style.fontKerning = "none";
              const i2 = e3.createElement("span");
              i2.classList.add("xterm-char-measure-element");
              const s2 = e3.createElement("span");
              s2.classList.add("xterm-char-measure-element"), s2.style.fontWeight = "bold";
              const r = e3.createElement("span");
              r.classList.add("xterm-char-measure-element"), r.style.fontStyle = "italic";
              const n = e3.createElement("span");
              n.classList.add("xterm-char-measure-element"), n.style.fontWeight = "bold", n.style.fontStyle = "italic", this._measureElements = [i2, s2, r, n], this._container.appendChild(i2), this._container.appendChild(s2), this._container.appendChild(r), this._container.appendChild(n), t3.appendChild(this._container), this.clear();
            }
            dispose() {
              this._container.remove(), this._measureElements.length = 0, this._holey = void 0;
            }
            clear() {
              this._flat.fill(-9999), this._holey = /* @__PURE__ */ new Map();
            }
            setFont(e3, t3, i2, s2) {
              e3 === this._font && t3 === this._fontSize && i2 === this._weight && s2 === this._weightBold || (this._font = e3, this._fontSize = t3, this._weight = i2, this._weightBold = s2, this._container.style.fontFamily = this._font, this._container.style.fontSize = `${this._fontSize}px`, this._measureElements[0].style.fontWeight = `${i2}`, this._measureElements[1].style.fontWeight = `${s2}`, this._measureElements[2].style.fontWeight = `${i2}`, this._measureElements[3].style.fontWeight = `${s2}`, this.clear());
            }
            get(e3, t3, i2) {
              let s2 = 0;
              if (!t3 && !i2 && 1 === e3.length && (s2 = e3.charCodeAt(0)) < 256) {
                if (-9999 !== this._flat[s2]) return this._flat[s2];
                const t4 = this._measure(e3, 0);
                return t4 > 0 && (this._flat[s2] = t4), t4;
              }
              let r = e3;
              t3 && (r += "B"), i2 && (r += "I");
              let n = this._holey.get(r);
              if (void 0 === n) {
                let s3 = 0;
                t3 && (s3 |= 1), i2 && (s3 |= 2), n = this._measure(e3, s3), n > 0 && this._holey.set(r, n);
              }
              return n;
            }
            _measure(e3, t3) {
              const i2 = this._measureElements[t3];
              return i2.textContent = e3.repeat(32), i2.offsetWidth / 32;
            }
          };
        }, 2223: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.TEXT_BASELINE = t2.DIM_OPACITY = t2.INVERTED_DEFAULT_COLOR = void 0;
          const s2 = i2(6114);
          t2.INVERTED_DEFAULT_COLOR = 257, t2.DIM_OPACITY = 0.5, t2.TEXT_BASELINE = s2.isFirefox || s2.isLegacyEdge ? "bottom" : "ideographic";
        }, 6171: (e2, t2) => {
          function i2(e3) {
            return 57508 <= e3 && e3 <= 57558;
          }
          function s2(e3) {
            return e3 >= 128512 && e3 <= 128591 || e3 >= 127744 && e3 <= 128511 || e3 >= 128640 && e3 <= 128767 || e3 >= 9728 && e3 <= 9983 || e3 >= 9984 && e3 <= 10175 || e3 >= 65024 && e3 <= 65039 || e3 >= 129280 && e3 <= 129535 || e3 >= 127462 && e3 <= 127487;
          }
          Object.defineProperty(t2, "__esModule", { value: true }), t2.computeNextVariantOffset = t2.createRenderDimensions = t2.treatGlyphAsBackgroundColor = t2.allowRescaling = t2.isEmoji = t2.isRestrictedPowerlineGlyph = t2.isPowerlineGlyph = t2.throwIfFalsy = void 0, t2.throwIfFalsy = function(e3) {
            if (!e3) throw new Error("value must not be falsy");
            return e3;
          }, t2.isPowerlineGlyph = i2, t2.isRestrictedPowerlineGlyph = function(e3) {
            return 57520 <= e3 && e3 <= 57527;
          }, t2.isEmoji = s2, t2.allowRescaling = function(e3, t3, r, n) {
            return 1 === t3 && r > Math.ceil(1.5 * n) && void 0 !== e3 && e3 > 255 && !s2(e3) && !i2(e3) && !(function(e4) {
              return 57344 <= e4 && e4 <= 63743;
            })(e3);
          }, t2.treatGlyphAsBackgroundColor = function(e3) {
            return i2(e3) || (function(e4) {
              return 9472 <= e4 && e4 <= 9631;
            })(e3);
          }, t2.createRenderDimensions = function() {
            return { css: { canvas: { width: 0, height: 0 }, cell: { width: 0, height: 0 } }, device: { canvas: { width: 0, height: 0 }, cell: { width: 0, height: 0 }, char: { width: 0, height: 0, left: 0, top: 0 } } };
          }, t2.computeNextVariantOffset = function(e3, t3, i3 = 0) {
            return (e3 - (2 * Math.round(t3) - i3)) % (2 * Math.round(t3));
          };
        }, 6052: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.createSelectionRenderModel = void 0;
          class i2 {
            constructor() {
              this.clear();
            }
            clear() {
              this.hasSelection = false, this.columnSelectMode = false, this.viewportStartRow = 0, this.viewportEndRow = 0, this.viewportCappedStartRow = 0, this.viewportCappedEndRow = 0, this.startCol = 0, this.endCol = 0, this.selectionStart = void 0, this.selectionEnd = void 0;
            }
            update(e3, t3, i3, s2 = false) {
              if (this.selectionStart = t3, this.selectionEnd = i3, !t3 || !i3 || t3[0] === i3[0] && t3[1] === i3[1]) return void this.clear();
              const r = e3.buffers.active.ydisp, n = t3[1] - r, o = i3[1] - r, a = Math.max(n, 0), h = Math.min(o, e3.rows - 1);
              a >= e3.rows || h < 0 ? this.clear() : (this.hasSelection = true, this.columnSelectMode = s2, this.viewportStartRow = n, this.viewportEndRow = o, this.viewportCappedStartRow = a, this.viewportCappedEndRow = h, this.startCol = t3[0], this.endCol = i3[0]);
            }
            isCellSelected(e3, t3, i3) {
              return !!this.hasSelection && (i3 -= e3.buffer.active.viewportY, this.columnSelectMode ? this.startCol <= this.endCol ? t3 >= this.startCol && i3 >= this.viewportCappedStartRow && t3 < this.endCol && i3 <= this.viewportCappedEndRow : t3 < this.startCol && i3 >= this.viewportCappedStartRow && t3 >= this.endCol && i3 <= this.viewportCappedEndRow : i3 > this.viewportStartRow && i3 < this.viewportEndRow || this.viewportStartRow === this.viewportEndRow && i3 === this.viewportStartRow && t3 >= this.startCol && t3 < this.endCol || this.viewportStartRow < this.viewportEndRow && i3 === this.viewportEndRow && t3 < this.endCol || this.viewportStartRow < this.viewportEndRow && i3 === this.viewportStartRow && t3 >= this.startCol);
            }
          }
          t2.createSelectionRenderModel = function() {
            return new i2();
          };
        }, 456: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.SelectionModel = void 0, t2.SelectionModel = class {
            constructor(e3) {
              this._bufferService = e3, this.isSelectAllActive = false, this.selectionStartLength = 0;
            }
            clearSelection() {
              this.selectionStart = void 0, this.selectionEnd = void 0, this.isSelectAllActive = false, this.selectionStartLength = 0;
            }
            get finalSelectionStart() {
              return this.isSelectAllActive ? [0, 0] : this.selectionEnd && this.selectionStart && this.areSelectionValuesReversed() ? this.selectionEnd : this.selectionStart;
            }
            get finalSelectionEnd() {
              if (this.isSelectAllActive) return [this._bufferService.cols, this._bufferService.buffer.ybase + this._bufferService.rows - 1];
              if (this.selectionStart) {
                if (!this.selectionEnd || this.areSelectionValuesReversed()) {
                  const e3 = this.selectionStart[0] + this.selectionStartLength;
                  return e3 > this._bufferService.cols ? e3 % this._bufferService.cols == 0 ? [this._bufferService.cols, this.selectionStart[1] + Math.floor(e3 / this._bufferService.cols) - 1] : [e3 % this._bufferService.cols, this.selectionStart[1] + Math.floor(e3 / this._bufferService.cols)] : [e3, this.selectionStart[1]];
                }
                if (this.selectionStartLength && this.selectionEnd[1] === this.selectionStart[1]) {
                  const e3 = this.selectionStart[0] + this.selectionStartLength;
                  return e3 > this._bufferService.cols ? [e3 % this._bufferService.cols, this.selectionStart[1] + Math.floor(e3 / this._bufferService.cols)] : [Math.max(e3, this.selectionEnd[0]), this.selectionEnd[1]];
                }
                return this.selectionEnd;
              }
            }
            areSelectionValuesReversed() {
              const e3 = this.selectionStart, t3 = this.selectionEnd;
              return !(!e3 || !t3) && (e3[1] > t3[1] || e3[1] === t3[1] && e3[0] > t3[0]);
            }
            handleTrim(e3) {
              return this.selectionStart && (this.selectionStart[1] -= e3), this.selectionEnd && (this.selectionEnd[1] -= e3), this.selectionEnd && this.selectionEnd[1] < 0 ? (this.clearSelection(), true) : (this.selectionStart && this.selectionStart[1] < 0 && (this.selectionStart[1] = 0), false);
            }
          };
        }, 428: function(e2, t2, i2) {
          var s2 = this && this.__decorate || function(e3, t3, i3, s3) {
            var r2, n2 = arguments.length, o2 = n2 < 3 ? t3 : null === s3 ? s3 = Object.getOwnPropertyDescriptor(t3, i3) : s3;
            if ("object" == typeof Reflect && "function" == typeof Reflect.decorate) o2 = Reflect.decorate(e3, t3, i3, s3);
            else for (var a2 = e3.length - 1; a2 >= 0; a2--) (r2 = e3[a2]) && (o2 = (n2 < 3 ? r2(o2) : n2 > 3 ? r2(t3, i3, o2) : r2(t3, i3)) || o2);
            return n2 > 3 && o2 && Object.defineProperty(t3, i3, o2), o2;
          }, r = this && this.__param || function(e3, t3) {
            return function(i3, s3) {
              t3(i3, s3, e3);
            };
          };
          Object.defineProperty(t2, "__esModule", { value: true }), t2.CharSizeService = void 0;
          const n = i2(2585), o = i2(8460), a = i2(844);
          let h = t2.CharSizeService = class extends a.Disposable {
            get hasValidSize() {
              return this.width > 0 && this.height > 0;
            }
            constructor(e3, t3, i3) {
              super(), this._optionsService = i3, this.width = 0, this.height = 0, this._onCharSizeChange = this.register(new o.EventEmitter()), this.onCharSizeChange = this._onCharSizeChange.event;
              try {
                this._measureStrategy = this.register(new d(this._optionsService));
              } catch {
                this._measureStrategy = this.register(new l(e3, t3, this._optionsService));
              }
              this.register(this._optionsService.onMultipleOptionChange(["fontFamily", "fontSize"], (() => this.measure())));
            }
            measure() {
              const e3 = this._measureStrategy.measure();
              e3.width === this.width && e3.height === this.height || (this.width = e3.width, this.height = e3.height, this._onCharSizeChange.fire());
            }
          };
          t2.CharSizeService = h = s2([r(2, n.IOptionsService)], h);
          class c extends a.Disposable {
            constructor() {
              super(...arguments), this._result = { width: 0, height: 0 };
            }
            _validateAndSet(e3, t3) {
              void 0 !== e3 && e3 > 0 && void 0 !== t3 && t3 > 0 && (this._result.width = e3, this._result.height = t3);
            }
          }
          class l extends c {
            constructor(e3, t3, i3) {
              super(), this._document = e3, this._parentElement = t3, this._optionsService = i3, this._measureElement = this._document.createElement("span"), this._measureElement.classList.add("xterm-char-measure-element"), this._measureElement.textContent = "W".repeat(32), this._measureElement.setAttribute("aria-hidden", "true"), this._measureElement.style.whiteSpace = "pre", this._measureElement.style.fontKerning = "none", this._parentElement.appendChild(this._measureElement);
            }
            measure() {
              return this._measureElement.style.fontFamily = this._optionsService.rawOptions.fontFamily, this._measureElement.style.fontSize = `${this._optionsService.rawOptions.fontSize}px`, this._validateAndSet(Number(this._measureElement.offsetWidth) / 32, Number(this._measureElement.offsetHeight)), this._result;
            }
          }
          class d extends c {
            constructor(e3) {
              super(), this._optionsService = e3, this._canvas = new OffscreenCanvas(100, 100), this._ctx = this._canvas.getContext("2d");
              const t3 = this._ctx.measureText("W");
              if (!("width" in t3 && "fontBoundingBoxAscent" in t3 && "fontBoundingBoxDescent" in t3)) throw new Error("Required font metrics not supported");
            }
            measure() {
              this._ctx.font = `${this._optionsService.rawOptions.fontSize}px ${this._optionsService.rawOptions.fontFamily}`;
              const e3 = this._ctx.measureText("W");
              return this._validateAndSet(e3.width, e3.fontBoundingBoxAscent + e3.fontBoundingBoxDescent), this._result;
            }
          }
        }, 4269: function(e2, t2, i2) {
          var s2 = this && this.__decorate || function(e3, t3, i3, s3) {
            var r2, n2 = arguments.length, o2 = n2 < 3 ? t3 : null === s3 ? s3 = Object.getOwnPropertyDescriptor(t3, i3) : s3;
            if ("object" == typeof Reflect && "function" == typeof Reflect.decorate) o2 = Reflect.decorate(e3, t3, i3, s3);
            else for (var a2 = e3.length - 1; a2 >= 0; a2--) (r2 = e3[a2]) && (o2 = (n2 < 3 ? r2(o2) : n2 > 3 ? r2(t3, i3, o2) : r2(t3, i3)) || o2);
            return n2 > 3 && o2 && Object.defineProperty(t3, i3, o2), o2;
          }, r = this && this.__param || function(e3, t3) {
            return function(i3, s3) {
              t3(i3, s3, e3);
            };
          };
          Object.defineProperty(t2, "__esModule", { value: true }), t2.CharacterJoinerService = t2.JoinedCellData = void 0;
          const n = i2(3734), o = i2(643), a = i2(511), h = i2(2585);
          class c extends n.AttributeData {
            constructor(e3, t3, i3) {
              super(), this.content = 0, this.combinedData = "", this.fg = e3.fg, this.bg = e3.bg, this.combinedData = t3, this._width = i3;
            }
            isCombined() {
              return 2097152;
            }
            getWidth() {
              return this._width;
            }
            getChars() {
              return this.combinedData;
            }
            getCode() {
              return 2097151;
            }
            setFromCharData(e3) {
              throw new Error("not implemented");
            }
            getAsCharData() {
              return [this.fg, this.getChars(), this.getWidth(), this.getCode()];
            }
          }
          t2.JoinedCellData = c;
          let l = t2.CharacterJoinerService = class e3 {
            constructor(e4) {
              this._bufferService = e4, this._characterJoiners = [], this._nextCharacterJoinerId = 0, this._workCell = new a.CellData();
            }
            register(e4) {
              const t3 = { id: this._nextCharacterJoinerId++, handler: e4 };
              return this._characterJoiners.push(t3), t3.id;
            }
            deregister(e4) {
              for (let t3 = 0; t3 < this._characterJoiners.length; t3++) if (this._characterJoiners[t3].id === e4) return this._characterJoiners.splice(t3, 1), true;
              return false;
            }
            getJoinedCharacters(e4) {
              if (0 === this._characterJoiners.length) return [];
              const t3 = this._bufferService.buffer.lines.get(e4);
              if (!t3 || 0 === t3.length) return [];
              const i3 = [], s3 = t3.translateToString(true);
              let r2 = 0, n2 = 0, a2 = 0, h2 = t3.getFg(0), c2 = t3.getBg(0);
              for (let e5 = 0; e5 < t3.getTrimmedLength(); e5++) if (t3.loadCell(e5, this._workCell), 0 !== this._workCell.getWidth()) {
                if (this._workCell.fg !== h2 || this._workCell.bg !== c2) {
                  if (e5 - r2 > 1) {
                    const e6 = this._getJoinedRanges(s3, a2, n2, t3, r2);
                    for (let t4 = 0; t4 < e6.length; t4++) i3.push(e6[t4]);
                  }
                  r2 = e5, a2 = n2, h2 = this._workCell.fg, c2 = this._workCell.bg;
                }
                n2 += this._workCell.getChars().length || o.WHITESPACE_CELL_CHAR.length;
              }
              if (this._bufferService.cols - r2 > 1) {
                const e5 = this._getJoinedRanges(s3, a2, n2, t3, r2);
                for (let t4 = 0; t4 < e5.length; t4++) i3.push(e5[t4]);
              }
              return i3;
            }
            _getJoinedRanges(t3, i3, s3, r2, n2) {
              const o2 = t3.substring(i3, s3);
              let a2 = [];
              try {
                a2 = this._characterJoiners[0].handler(o2);
              } catch (e4) {
                console.error(e4);
              }
              for (let t4 = 1; t4 < this._characterJoiners.length; t4++) try {
                const i4 = this._characterJoiners[t4].handler(o2);
                for (let t5 = 0; t5 < i4.length; t5++) e3._mergeRanges(a2, i4[t5]);
              } catch (e4) {
                console.error(e4);
              }
              return this._stringRangesToCellRanges(a2, r2, n2), a2;
            }
            _stringRangesToCellRanges(e4, t3, i3) {
              let s3 = 0, r2 = false, n2 = 0, a2 = e4[s3];
              if (a2) {
                for (let h2 = i3; h2 < this._bufferService.cols; h2++) {
                  const i4 = t3.getWidth(h2), c2 = t3.getString(h2).length || o.WHITESPACE_CELL_CHAR.length;
                  if (0 !== i4) {
                    if (!r2 && a2[0] <= n2 && (a2[0] = h2, r2 = true), a2[1] <= n2) {
                      if (a2[1] = h2, a2 = e4[++s3], !a2) break;
                      a2[0] <= n2 ? (a2[0] = h2, r2 = true) : r2 = false;
                    }
                    n2 += c2;
                  }
                }
                a2 && (a2[1] = this._bufferService.cols);
              }
            }
            static _mergeRanges(e4, t3) {
              let i3 = false;
              for (let s3 = 0; s3 < e4.length; s3++) {
                const r2 = e4[s3];
                if (i3) {
                  if (t3[1] <= r2[0]) return e4[s3 - 1][1] = t3[1], e4;
                  if (t3[1] <= r2[1]) return e4[s3 - 1][1] = Math.max(t3[1], r2[1]), e4.splice(s3, 1), e4;
                  e4.splice(s3, 1), s3--;
                } else {
                  if (t3[1] <= r2[0]) return e4.splice(s3, 0, t3), e4;
                  if (t3[1] <= r2[1]) return r2[0] = Math.min(t3[0], r2[0]), e4;
                  t3[0] < r2[1] && (r2[0] = Math.min(t3[0], r2[0]), i3 = true);
                }
              }
              return i3 ? e4[e4.length - 1][1] = t3[1] : e4.push(t3), e4;
            }
          };
          t2.CharacterJoinerService = l = s2([r(0, h.IBufferService)], l);
        }, 5114: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.CoreBrowserService = void 0;
          const s2 = i2(844), r = i2(8460), n = i2(3656);
          class o extends s2.Disposable {
            constructor(e3, t3, i3) {
              super(), this._textarea = e3, this._window = t3, this.mainDocument = i3, this._isFocused = false, this._cachedIsFocused = void 0, this._screenDprMonitor = new a(this._window), this._onDprChange = this.register(new r.EventEmitter()), this.onDprChange = this._onDprChange.event, this._onWindowChange = this.register(new r.EventEmitter()), this.onWindowChange = this._onWindowChange.event, this.register(this.onWindowChange(((e4) => this._screenDprMonitor.setWindow(e4)))), this.register((0, r.forwardEvent)(this._screenDprMonitor.onDprChange, this._onDprChange)), this._textarea.addEventListener("focus", (() => this._isFocused = true)), this._textarea.addEventListener("blur", (() => this._isFocused = false));
            }
            get window() {
              return this._window;
            }
            set window(e3) {
              this._window !== e3 && (this._window = e3, this._onWindowChange.fire(this._window));
            }
            get dpr() {
              return this.window.devicePixelRatio;
            }
            get isFocused() {
              return void 0 === this._cachedIsFocused && (this._cachedIsFocused = this._isFocused && this._textarea.ownerDocument.hasFocus(), queueMicrotask((() => this._cachedIsFocused = void 0))), this._cachedIsFocused;
            }
          }
          t2.CoreBrowserService = o;
          class a extends s2.Disposable {
            constructor(e3) {
              super(), this._parentWindow = e3, this._windowResizeListener = this.register(new s2.MutableDisposable()), this._onDprChange = this.register(new r.EventEmitter()), this.onDprChange = this._onDprChange.event, this._outerListener = () => this._setDprAndFireIfDiffers(), this._currentDevicePixelRatio = this._parentWindow.devicePixelRatio, this._updateDpr(), this._setWindowResizeListener(), this.register((0, s2.toDisposable)((() => this.clearListener())));
            }
            setWindow(e3) {
              this._parentWindow = e3, this._setWindowResizeListener(), this._setDprAndFireIfDiffers();
            }
            _setWindowResizeListener() {
              this._windowResizeListener.value = (0, n.addDisposableDomListener)(this._parentWindow, "resize", (() => this._setDprAndFireIfDiffers()));
            }
            _setDprAndFireIfDiffers() {
              this._parentWindow.devicePixelRatio !== this._currentDevicePixelRatio && this._onDprChange.fire(this._parentWindow.devicePixelRatio), this._updateDpr();
            }
            _updateDpr() {
              this._outerListener && (this._resolutionMediaMatchList?.removeListener(this._outerListener), this._currentDevicePixelRatio = this._parentWindow.devicePixelRatio, this._resolutionMediaMatchList = this._parentWindow.matchMedia(`screen and (resolution: ${this._parentWindow.devicePixelRatio}dppx)`), this._resolutionMediaMatchList.addListener(this._outerListener));
            }
            clearListener() {
              this._resolutionMediaMatchList && this._outerListener && (this._resolutionMediaMatchList.removeListener(this._outerListener), this._resolutionMediaMatchList = void 0, this._outerListener = void 0);
            }
          }
        }, 779: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.LinkProviderService = void 0;
          const s2 = i2(844);
          class r extends s2.Disposable {
            constructor() {
              super(), this.linkProviders = [], this.register((0, s2.toDisposable)((() => this.linkProviders.length = 0)));
            }
            registerLinkProvider(e3) {
              return this.linkProviders.push(e3), { dispose: () => {
                const t3 = this.linkProviders.indexOf(e3);
                -1 !== t3 && this.linkProviders.splice(t3, 1);
              } };
            }
          }
          t2.LinkProviderService = r;
        }, 8934: function(e2, t2, i2) {
          var s2 = this && this.__decorate || function(e3, t3, i3, s3) {
            var r2, n2 = arguments.length, o2 = n2 < 3 ? t3 : null === s3 ? s3 = Object.getOwnPropertyDescriptor(t3, i3) : s3;
            if ("object" == typeof Reflect && "function" == typeof Reflect.decorate) o2 = Reflect.decorate(e3, t3, i3, s3);
            else for (var a2 = e3.length - 1; a2 >= 0; a2--) (r2 = e3[a2]) && (o2 = (n2 < 3 ? r2(o2) : n2 > 3 ? r2(t3, i3, o2) : r2(t3, i3)) || o2);
            return n2 > 3 && o2 && Object.defineProperty(t3, i3, o2), o2;
          }, r = this && this.__param || function(e3, t3) {
            return function(i3, s3) {
              t3(i3, s3, e3);
            };
          };
          Object.defineProperty(t2, "__esModule", { value: true }), t2.MouseService = void 0;
          const n = i2(4725), o = i2(9806);
          let a = t2.MouseService = class {
            constructor(e3, t3) {
              this._renderService = e3, this._charSizeService = t3;
            }
            getCoords(e3, t3, i3, s3, r2) {
              return (0, o.getCoords)(window, e3, t3, i3, s3, this._charSizeService.hasValidSize, this._renderService.dimensions.css.cell.width, this._renderService.dimensions.css.cell.height, r2);
            }
            getMouseReportCoords(e3, t3) {
              const i3 = (0, o.getCoordsRelativeToElement)(window, e3, t3);
              if (this._charSizeService.hasValidSize) return i3[0] = Math.min(Math.max(i3[0], 0), this._renderService.dimensions.css.canvas.width - 1), i3[1] = Math.min(Math.max(i3[1], 0), this._renderService.dimensions.css.canvas.height - 1), { col: Math.floor(i3[0] / this._renderService.dimensions.css.cell.width), row: Math.floor(i3[1] / this._renderService.dimensions.css.cell.height), x: Math.floor(i3[0]), y: Math.floor(i3[1]) };
            }
          };
          t2.MouseService = a = s2([r(0, n.IRenderService), r(1, n.ICharSizeService)], a);
        }, 3230: function(e2, t2, i2) {
          var s2 = this && this.__decorate || function(e3, t3, i3, s3) {
            var r2, n2 = arguments.length, o2 = n2 < 3 ? t3 : null === s3 ? s3 = Object.getOwnPropertyDescriptor(t3, i3) : s3;
            if ("object" == typeof Reflect && "function" == typeof Reflect.decorate) o2 = Reflect.decorate(e3, t3, i3, s3);
            else for (var a2 = e3.length - 1; a2 >= 0; a2--) (r2 = e3[a2]) && (o2 = (n2 < 3 ? r2(o2) : n2 > 3 ? r2(t3, i3, o2) : r2(t3, i3)) || o2);
            return n2 > 3 && o2 && Object.defineProperty(t3, i3, o2), o2;
          }, r = this && this.__param || function(e3, t3) {
            return function(i3, s3) {
              t3(i3, s3, e3);
            };
          };
          Object.defineProperty(t2, "__esModule", { value: true }), t2.RenderService = void 0;
          const n = i2(6193), o = i2(4725), a = i2(8460), h = i2(844), c = i2(7226), l = i2(2585);
          let d = t2.RenderService = class extends h.Disposable {
            get dimensions() {
              return this._renderer.value.dimensions;
            }
            constructor(e3, t3, i3, s3, r2, o2, l2, d2) {
              super(), this._rowCount = e3, this._charSizeService = s3, this._renderer = this.register(new h.MutableDisposable()), this._pausedResizeTask = new c.DebouncedIdleTask(), this._observerDisposable = this.register(new h.MutableDisposable()), this._isPaused = false, this._needsFullRefresh = false, this._isNextRenderRedrawOnly = true, this._needsSelectionRefresh = false, this._canvasWidth = 0, this._canvasHeight = 0, this._selectionState = { start: void 0, end: void 0, columnSelectMode: false }, this._onDimensionsChange = this.register(new a.EventEmitter()), this.onDimensionsChange = this._onDimensionsChange.event, this._onRenderedViewportChange = this.register(new a.EventEmitter()), this.onRenderedViewportChange = this._onRenderedViewportChange.event, this._onRender = this.register(new a.EventEmitter()), this.onRender = this._onRender.event, this._onRefreshRequest = this.register(new a.EventEmitter()), this.onRefreshRequest = this._onRefreshRequest.event, this._renderDebouncer = new n.RenderDebouncer(((e4, t4) => this._renderRows(e4, t4)), l2), this.register(this._renderDebouncer), this.register(l2.onDprChange((() => this.handleDevicePixelRatioChange()))), this.register(o2.onResize((() => this._fullRefresh()))), this.register(o2.buffers.onBufferActivate((() => this._renderer.value?.clear()))), this.register(i3.onOptionChange((() => this._handleOptionsChanged()))), this.register(this._charSizeService.onCharSizeChange((() => this.handleCharSizeChanged()))), this.register(r2.onDecorationRegistered((() => this._fullRefresh()))), this.register(r2.onDecorationRemoved((() => this._fullRefresh()))), this.register(i3.onMultipleOptionChange(["customGlyphs", "drawBoldTextInBrightColors", "letterSpacing", "lineHeight", "fontFamily", "fontSize", "fontWeight", "fontWeightBold", "minimumContrastRatio", "rescaleOverlappingGlyphs"], (() => {
                this.clear(), this.handleResize(o2.cols, o2.rows), this._fullRefresh();
              }))), this.register(i3.onMultipleOptionChange(["cursorBlink", "cursorStyle"], (() => this.refreshRows(o2.buffer.y, o2.buffer.y, true)))), this.register(d2.onChangeColors((() => this._fullRefresh()))), this._registerIntersectionObserver(l2.window, t3), this.register(l2.onWindowChange(((e4) => this._registerIntersectionObserver(e4, t3))));
            }
            _registerIntersectionObserver(e3, t3) {
              if ("IntersectionObserver" in e3) {
                const i3 = new e3.IntersectionObserver(((e4) => this._handleIntersectionChange(e4[e4.length - 1])), { threshold: 0 });
                i3.observe(t3), this._observerDisposable.value = (0, h.toDisposable)((() => i3.disconnect()));
              }
            }
            _handleIntersectionChange(e3) {
              this._isPaused = void 0 === e3.isIntersecting ? 0 === e3.intersectionRatio : !e3.isIntersecting, this._isPaused || this._charSizeService.hasValidSize || this._charSizeService.measure(), !this._isPaused && this._needsFullRefresh && (this._pausedResizeTask.flush(), this.refreshRows(0, this._rowCount - 1), this._needsFullRefresh = false);
            }
            refreshRows(e3, t3, i3 = false) {
              this._isPaused ? this._needsFullRefresh = true : (i3 || (this._isNextRenderRedrawOnly = false), this._renderDebouncer.refresh(e3, t3, this._rowCount));
            }
            _renderRows(e3, t3) {
              this._renderer.value && (e3 = Math.min(e3, this._rowCount - 1), t3 = Math.min(t3, this._rowCount - 1), this._renderer.value.renderRows(e3, t3), this._needsSelectionRefresh && (this._renderer.value.handleSelectionChanged(this._selectionState.start, this._selectionState.end, this._selectionState.columnSelectMode), this._needsSelectionRefresh = false), this._isNextRenderRedrawOnly || this._onRenderedViewportChange.fire({ start: e3, end: t3 }), this._onRender.fire({ start: e3, end: t3 }), this._isNextRenderRedrawOnly = true);
            }
            resize(e3, t3) {
              this._rowCount = t3, this._fireOnCanvasResize();
            }
            _handleOptionsChanged() {
              this._renderer.value && (this.refreshRows(0, this._rowCount - 1), this._fireOnCanvasResize());
            }
            _fireOnCanvasResize() {
              this._renderer.value && (this._renderer.value.dimensions.css.canvas.width === this._canvasWidth && this._renderer.value.dimensions.css.canvas.height === this._canvasHeight || this._onDimensionsChange.fire(this._renderer.value.dimensions));
            }
            hasRenderer() {
              return !!this._renderer.value;
            }
            setRenderer(e3) {
              this._renderer.value = e3, this._renderer.value && (this._renderer.value.onRequestRedraw(((e4) => this.refreshRows(e4.start, e4.end, true))), this._needsSelectionRefresh = true, this._fullRefresh());
            }
            addRefreshCallback(e3) {
              return this._renderDebouncer.addRefreshCallback(e3);
            }
            _fullRefresh() {
              this._isPaused ? this._needsFullRefresh = true : this.refreshRows(0, this._rowCount - 1);
            }
            clearTextureAtlas() {
              this._renderer.value && (this._renderer.value.clearTextureAtlas?.(), this._fullRefresh());
            }
            handleDevicePixelRatioChange() {
              this._charSizeService.measure(), this._renderer.value && (this._renderer.value.handleDevicePixelRatioChange(), this.refreshRows(0, this._rowCount - 1));
            }
            handleResize(e3, t3) {
              this._renderer.value && (this._isPaused ? this._pausedResizeTask.set((() => this._renderer.value?.handleResize(e3, t3))) : this._renderer.value.handleResize(e3, t3), this._fullRefresh());
            }
            handleCharSizeChanged() {
              this._renderer.value?.handleCharSizeChanged();
            }
            handleBlur() {
              this._renderer.value?.handleBlur();
            }
            handleFocus() {
              this._renderer.value?.handleFocus();
            }
            handleSelectionChanged(e3, t3, i3) {
              this._selectionState.start = e3, this._selectionState.end = t3, this._selectionState.columnSelectMode = i3, this._renderer.value?.handleSelectionChanged(e3, t3, i3);
            }
            handleCursorMove() {
              this._renderer.value?.handleCursorMove();
            }
            clear() {
              this._renderer.value?.clear();
            }
          };
          t2.RenderService = d = s2([r(2, l.IOptionsService), r(3, o.ICharSizeService), r(4, l.IDecorationService), r(5, l.IBufferService), r(6, o.ICoreBrowserService), r(7, o.IThemeService)], d);
        }, 9312: function(e2, t2, i2) {
          var s2 = this && this.__decorate || function(e3, t3, i3, s3) {
            var r2, n2 = arguments.length, o2 = n2 < 3 ? t3 : null === s3 ? s3 = Object.getOwnPropertyDescriptor(t3, i3) : s3;
            if ("object" == typeof Reflect && "function" == typeof Reflect.decorate) o2 = Reflect.decorate(e3, t3, i3, s3);
            else for (var a2 = e3.length - 1; a2 >= 0; a2--) (r2 = e3[a2]) && (o2 = (n2 < 3 ? r2(o2) : n2 > 3 ? r2(t3, i3, o2) : r2(t3, i3)) || o2);
            return n2 > 3 && o2 && Object.defineProperty(t3, i3, o2), o2;
          }, r = this && this.__param || function(e3, t3) {
            return function(i3, s3) {
              t3(i3, s3, e3);
            };
          };
          Object.defineProperty(t2, "__esModule", { value: true }), t2.SelectionService = void 0;
          const n = i2(9806), o = i2(9504), a = i2(456), h = i2(4725), c = i2(8460), l = i2(844), d = i2(6114), _ = i2(4841), u = i2(511), f = i2(2585), v = String.fromCharCode(160), p = new RegExp(v, "g");
          let g = t2.SelectionService = class extends l.Disposable {
            constructor(e3, t3, i3, s3, r2, n2, o2, h2, d2) {
              super(), this._element = e3, this._screenElement = t3, this._linkifier = i3, this._bufferService = s3, this._coreService = r2, this._mouseService = n2, this._optionsService = o2, this._renderService = h2, this._coreBrowserService = d2, this._dragScrollAmount = 0, this._enabled = true, this._workCell = new u.CellData(), this._mouseDownTimeStamp = 0, this._oldHasSelection = false, this._oldSelectionStart = void 0, this._oldSelectionEnd = void 0, this._onLinuxMouseSelection = this.register(new c.EventEmitter()), this.onLinuxMouseSelection = this._onLinuxMouseSelection.event, this._onRedrawRequest = this.register(new c.EventEmitter()), this.onRequestRedraw = this._onRedrawRequest.event, this._onSelectionChange = this.register(new c.EventEmitter()), this.onSelectionChange = this._onSelectionChange.event, this._onRequestScrollLines = this.register(new c.EventEmitter()), this.onRequestScrollLines = this._onRequestScrollLines.event, this._mouseMoveListener = (e4) => this._handleMouseMove(e4), this._mouseUpListener = (e4) => this._handleMouseUp(e4), this._coreService.onUserInput((() => {
                this.hasSelection && this.clearSelection();
              })), this._trimListener = this._bufferService.buffer.lines.onTrim(((e4) => this._handleTrim(e4))), this.register(this._bufferService.buffers.onBufferActivate(((e4) => this._handleBufferActivate(e4)))), this.enable(), this._model = new a.SelectionModel(this._bufferService), this._activeSelectionMode = 0, this.register((0, l.toDisposable)((() => {
                this._removeMouseDownListeners();
              })));
            }
            reset() {
              this.clearSelection();
            }
            disable() {
              this.clearSelection(), this._enabled = false;
            }
            enable() {
              this._enabled = true;
            }
            get selectionStart() {
              return this._model.finalSelectionStart;
            }
            get selectionEnd() {
              return this._model.finalSelectionEnd;
            }
            get hasSelection() {
              const e3 = this._model.finalSelectionStart, t3 = this._model.finalSelectionEnd;
              return !(!e3 || !t3 || e3[0] === t3[0] && e3[1] === t3[1]);
            }
            get selectionText() {
              const e3 = this._model.finalSelectionStart, t3 = this._model.finalSelectionEnd;
              if (!e3 || !t3) return "";
              const i3 = this._bufferService.buffer, s3 = [];
              if (3 === this._activeSelectionMode) {
                if (e3[0] === t3[0]) return "";
                const r2 = e3[0] < t3[0] ? e3[0] : t3[0], n2 = e3[0] < t3[0] ? t3[0] : e3[0];
                for (let o2 = e3[1]; o2 <= t3[1]; o2++) {
                  const e4 = i3.translateBufferLineToString(o2, true, r2, n2);
                  s3.push(e4);
                }
              } else {
                const r2 = e3[1] === t3[1] ? t3[0] : void 0;
                s3.push(i3.translateBufferLineToString(e3[1], true, e3[0], r2));
                for (let r3 = e3[1] + 1; r3 <= t3[1] - 1; r3++) {
                  const e4 = i3.lines.get(r3), t4 = i3.translateBufferLineToString(r3, true);
                  e4?.isWrapped ? s3[s3.length - 1] += t4 : s3.push(t4);
                }
                if (e3[1] !== t3[1]) {
                  const e4 = i3.lines.get(t3[1]), r3 = i3.translateBufferLineToString(t3[1], true, 0, t3[0]);
                  e4 && e4.isWrapped ? s3[s3.length - 1] += r3 : s3.push(r3);
                }
              }
              return s3.map(((e4) => e4.replace(p, " "))).join(d.isWindows ? "\r\n" : "\n");
            }
            clearSelection() {
              this._model.clearSelection(), this._removeMouseDownListeners(), this.refresh(), this._onSelectionChange.fire();
            }
            refresh(e3) {
              this._refreshAnimationFrame || (this._refreshAnimationFrame = this._coreBrowserService.window.requestAnimationFrame((() => this._refresh()))), d.isLinux && e3 && this.selectionText.length && this._onLinuxMouseSelection.fire(this.selectionText);
            }
            _refresh() {
              this._refreshAnimationFrame = void 0, this._onRedrawRequest.fire({ start: this._model.finalSelectionStart, end: this._model.finalSelectionEnd, columnSelectMode: 3 === this._activeSelectionMode });
            }
            _isClickInSelection(e3) {
              const t3 = this._getMouseBufferCoords(e3), i3 = this._model.finalSelectionStart, s3 = this._model.finalSelectionEnd;
              return !!(i3 && s3 && t3) && this._areCoordsInSelection(t3, i3, s3);
            }
            isCellInSelection(e3, t3) {
              const i3 = this._model.finalSelectionStart, s3 = this._model.finalSelectionEnd;
              return !(!i3 || !s3) && this._areCoordsInSelection([e3, t3], i3, s3);
            }
            _areCoordsInSelection(e3, t3, i3) {
              return e3[1] > t3[1] && e3[1] < i3[1] || t3[1] === i3[1] && e3[1] === t3[1] && e3[0] >= t3[0] && e3[0] < i3[0] || t3[1] < i3[1] && e3[1] === i3[1] && e3[0] < i3[0] || t3[1] < i3[1] && e3[1] === t3[1] && e3[0] >= t3[0];
            }
            _selectWordAtCursor(e3, t3) {
              const i3 = this._linkifier.currentLink?.link?.range;
              if (i3) return this._model.selectionStart = [i3.start.x - 1, i3.start.y - 1], this._model.selectionStartLength = (0, _.getRangeLength)(i3, this._bufferService.cols), this._model.selectionEnd = void 0, true;
              const s3 = this._getMouseBufferCoords(e3);
              return !!s3 && (this._selectWordAt(s3, t3), this._model.selectionEnd = void 0, true);
            }
            selectAll() {
              this._model.isSelectAllActive = true, this.refresh(), this._onSelectionChange.fire();
            }
            selectLines(e3, t3) {
              this._model.clearSelection(), e3 = Math.max(e3, 0), t3 = Math.min(t3, this._bufferService.buffer.lines.length - 1), this._model.selectionStart = [0, e3], this._model.selectionEnd = [this._bufferService.cols, t3], this.refresh(), this._onSelectionChange.fire();
            }
            _handleTrim(e3) {
              this._model.handleTrim(e3) && this.refresh();
            }
            _getMouseBufferCoords(e3) {
              const t3 = this._mouseService.getCoords(e3, this._screenElement, this._bufferService.cols, this._bufferService.rows, true);
              if (t3) return t3[0]--, t3[1]--, t3[1] += this._bufferService.buffer.ydisp, t3;
            }
            _getMouseEventScrollAmount(e3) {
              let t3 = (0, n.getCoordsRelativeToElement)(this._coreBrowserService.window, e3, this._screenElement)[1];
              const i3 = this._renderService.dimensions.css.canvas.height;
              return t3 >= 0 && t3 <= i3 ? 0 : (t3 > i3 && (t3 -= i3), t3 = Math.min(Math.max(t3, -50), 50), t3 /= 50, t3 / Math.abs(t3) + Math.round(14 * t3));
            }
            shouldForceSelection(e3) {
              return d.isMac ? e3.altKey && this._optionsService.rawOptions.macOptionClickForcesSelection : e3.shiftKey;
            }
            handleMouseDown(e3) {
              if (this._mouseDownTimeStamp = e3.timeStamp, (2 !== e3.button || !this.hasSelection) && 0 === e3.button) {
                if (!this._enabled) {
                  if (!this.shouldForceSelection(e3)) return;
                  e3.stopPropagation();
                }
                e3.preventDefault(), this._dragScrollAmount = 0, this._enabled && e3.shiftKey ? this._handleIncrementalClick(e3) : 1 === e3.detail ? this._handleSingleClick(e3) : 2 === e3.detail ? this._handleDoubleClick(e3) : 3 === e3.detail && this._handleTripleClick(e3), this._addMouseDownListeners(), this.refresh(true);
              }
            }
            _addMouseDownListeners() {
              this._screenElement.ownerDocument && (this._screenElement.ownerDocument.addEventListener("mousemove", this._mouseMoveListener), this._screenElement.ownerDocument.addEventListener("mouseup", this._mouseUpListener)), this._dragScrollIntervalTimer = this._coreBrowserService.window.setInterval((() => this._dragScroll()), 50);
            }
            _removeMouseDownListeners() {
              this._screenElement.ownerDocument && (this._screenElement.ownerDocument.removeEventListener("mousemove", this._mouseMoveListener), this._screenElement.ownerDocument.removeEventListener("mouseup", this._mouseUpListener)), this._coreBrowserService.window.clearInterval(this._dragScrollIntervalTimer), this._dragScrollIntervalTimer = void 0;
            }
            _handleIncrementalClick(e3) {
              this._model.selectionStart && (this._model.selectionEnd = this._getMouseBufferCoords(e3));
            }
            _handleSingleClick(e3) {
              if (this._model.selectionStartLength = 0, this._model.isSelectAllActive = false, this._activeSelectionMode = this.shouldColumnSelect(e3) ? 3 : 0, this._model.selectionStart = this._getMouseBufferCoords(e3), !this._model.selectionStart) return;
              this._model.selectionEnd = void 0;
              const t3 = this._bufferService.buffer.lines.get(this._model.selectionStart[1]);
              t3 && t3.length !== this._model.selectionStart[0] && 0 === t3.hasWidth(this._model.selectionStart[0]) && this._model.selectionStart[0]++;
            }
            _handleDoubleClick(e3) {
              this._selectWordAtCursor(e3, true) && (this._activeSelectionMode = 1);
            }
            _handleTripleClick(e3) {
              const t3 = this._getMouseBufferCoords(e3);
              t3 && (this._activeSelectionMode = 2, this._selectLineAt(t3[1]));
            }
            shouldColumnSelect(e3) {
              return e3.altKey && !(d.isMac && this._optionsService.rawOptions.macOptionClickForcesSelection);
            }
            _handleMouseMove(e3) {
              if (e3.stopImmediatePropagation(), !this._model.selectionStart) return;
              const t3 = this._model.selectionEnd ? [this._model.selectionEnd[0], this._model.selectionEnd[1]] : null;
              if (this._model.selectionEnd = this._getMouseBufferCoords(e3), !this._model.selectionEnd) return void this.refresh(true);
              2 === this._activeSelectionMode ? this._model.selectionEnd[1] < this._model.selectionStart[1] ? this._model.selectionEnd[0] = 0 : this._model.selectionEnd[0] = this._bufferService.cols : 1 === this._activeSelectionMode && this._selectToWordAt(this._model.selectionEnd), this._dragScrollAmount = this._getMouseEventScrollAmount(e3), 3 !== this._activeSelectionMode && (this._dragScrollAmount > 0 ? this._model.selectionEnd[0] = this._bufferService.cols : this._dragScrollAmount < 0 && (this._model.selectionEnd[0] = 0));
              const i3 = this._bufferService.buffer;
              if (this._model.selectionEnd[1] < i3.lines.length) {
                const e4 = i3.lines.get(this._model.selectionEnd[1]);
                e4 && 0 === e4.hasWidth(this._model.selectionEnd[0]) && this._model.selectionEnd[0] < this._bufferService.cols && this._model.selectionEnd[0]++;
              }
              t3 && t3[0] === this._model.selectionEnd[0] && t3[1] === this._model.selectionEnd[1] || this.refresh(true);
            }
            _dragScroll() {
              if (this._model.selectionEnd && this._model.selectionStart && this._dragScrollAmount) {
                this._onRequestScrollLines.fire({ amount: this._dragScrollAmount, suppressScrollEvent: false });
                const e3 = this._bufferService.buffer;
                this._dragScrollAmount > 0 ? (3 !== this._activeSelectionMode && (this._model.selectionEnd[0] = this._bufferService.cols), this._model.selectionEnd[1] = Math.min(e3.ydisp + this._bufferService.rows, e3.lines.length - 1)) : (3 !== this._activeSelectionMode && (this._model.selectionEnd[0] = 0), this._model.selectionEnd[1] = e3.ydisp), this.refresh();
              }
            }
            _handleMouseUp(e3) {
              const t3 = e3.timeStamp - this._mouseDownTimeStamp;
              if (this._removeMouseDownListeners(), this.selectionText.length <= 1 && t3 < 500 && e3.altKey && this._optionsService.rawOptions.altClickMovesCursor) {
                if (this._bufferService.buffer.ybase === this._bufferService.buffer.ydisp) {
                  const t4 = this._mouseService.getCoords(e3, this._element, this._bufferService.cols, this._bufferService.rows, false);
                  if (t4 && void 0 !== t4[0] && void 0 !== t4[1]) {
                    const e4 = (0, o.moveToCellSequence)(t4[0] - 1, t4[1] - 1, this._bufferService, this._coreService.decPrivateModes.applicationCursorKeys);
                    this._coreService.triggerDataEvent(e4, true);
                  }
                }
              } else this._fireEventIfSelectionChanged();
            }
            _fireEventIfSelectionChanged() {
              const e3 = this._model.finalSelectionStart, t3 = this._model.finalSelectionEnd, i3 = !(!e3 || !t3 || e3[0] === t3[0] && e3[1] === t3[1]);
              i3 ? e3 && t3 && (this._oldSelectionStart && this._oldSelectionEnd && e3[0] === this._oldSelectionStart[0] && e3[1] === this._oldSelectionStart[1] && t3[0] === this._oldSelectionEnd[0] && t3[1] === this._oldSelectionEnd[1] || this._fireOnSelectionChange(e3, t3, i3)) : this._oldHasSelection && this._fireOnSelectionChange(e3, t3, i3);
            }
            _fireOnSelectionChange(e3, t3, i3) {
              this._oldSelectionStart = e3, this._oldSelectionEnd = t3, this._oldHasSelection = i3, this._onSelectionChange.fire();
            }
            _handleBufferActivate(e3) {
              this.clearSelection(), this._trimListener.dispose(), this._trimListener = e3.activeBuffer.lines.onTrim(((e4) => this._handleTrim(e4)));
            }
            _convertViewportColToCharacterIndex(e3, t3) {
              let i3 = t3;
              for (let s3 = 0; t3 >= s3; s3++) {
                const r2 = e3.loadCell(s3, this._workCell).getChars().length;
                0 === this._workCell.getWidth() ? i3-- : r2 > 1 && t3 !== s3 && (i3 += r2 - 1);
              }
              return i3;
            }
            setSelection(e3, t3, i3) {
              this._model.clearSelection(), this._removeMouseDownListeners(), this._model.selectionStart = [e3, t3], this._model.selectionStartLength = i3, this.refresh(), this._fireEventIfSelectionChanged();
            }
            rightClickSelect(e3) {
              this._isClickInSelection(e3) || (this._selectWordAtCursor(e3, false) && this.refresh(true), this._fireEventIfSelectionChanged());
            }
            _getWordAt(e3, t3, i3 = true, s3 = true) {
              if (e3[0] >= this._bufferService.cols) return;
              const r2 = this._bufferService.buffer, n2 = r2.lines.get(e3[1]);
              if (!n2) return;
              const o2 = r2.translateBufferLineToString(e3[1], false);
              let a2 = this._convertViewportColToCharacterIndex(n2, e3[0]), h2 = a2;
              const c2 = e3[0] - a2;
              let l2 = 0, d2 = 0, _2 = 0, u2 = 0;
              if (" " === o2.charAt(a2)) {
                for (; a2 > 0 && " " === o2.charAt(a2 - 1); ) a2--;
                for (; h2 < o2.length && " " === o2.charAt(h2 + 1); ) h2++;
              } else {
                let t4 = e3[0], i4 = e3[0];
                0 === n2.getWidth(t4) && (l2++, t4--), 2 === n2.getWidth(i4) && (d2++, i4++);
                const s4 = n2.getString(i4).length;
                for (s4 > 1 && (u2 += s4 - 1, h2 += s4 - 1); t4 > 0 && a2 > 0 && !this._isCharWordSeparator(n2.loadCell(t4 - 1, this._workCell)); ) {
                  n2.loadCell(t4 - 1, this._workCell);
                  const e4 = this._workCell.getChars().length;
                  0 === this._workCell.getWidth() ? (l2++, t4--) : e4 > 1 && (_2 += e4 - 1, a2 -= e4 - 1), a2--, t4--;
                }
                for (; i4 < n2.length && h2 + 1 < o2.length && !this._isCharWordSeparator(n2.loadCell(i4 + 1, this._workCell)); ) {
                  n2.loadCell(i4 + 1, this._workCell);
                  const e4 = this._workCell.getChars().length;
                  2 === this._workCell.getWidth() ? (d2++, i4++) : e4 > 1 && (u2 += e4 - 1, h2 += e4 - 1), h2++, i4++;
                }
              }
              h2++;
              let f2 = a2 + c2 - l2 + _2, v2 = Math.min(this._bufferService.cols, h2 - a2 + l2 + d2 - _2 - u2);
              if (t3 || "" !== o2.slice(a2, h2).trim()) {
                if (i3 && 0 === f2 && 32 !== n2.getCodePoint(0)) {
                  const t4 = r2.lines.get(e3[1] - 1);
                  if (t4 && n2.isWrapped && 32 !== t4.getCodePoint(this._bufferService.cols - 1)) {
                    const t5 = this._getWordAt([this._bufferService.cols - 1, e3[1] - 1], false, true, false);
                    if (t5) {
                      const e4 = this._bufferService.cols - t5.start;
                      f2 -= e4, v2 += e4;
                    }
                  }
                }
                if (s3 && f2 + v2 === this._bufferService.cols && 32 !== n2.getCodePoint(this._bufferService.cols - 1)) {
                  const t4 = r2.lines.get(e3[1] + 1);
                  if (t4?.isWrapped && 32 !== t4.getCodePoint(0)) {
                    const t5 = this._getWordAt([0, e3[1] + 1], false, false, true);
                    t5 && (v2 += t5.length);
                  }
                }
                return { start: f2, length: v2 };
              }
            }
            _selectWordAt(e3, t3) {
              const i3 = this._getWordAt(e3, t3);
              if (i3) {
                for (; i3.start < 0; ) i3.start += this._bufferService.cols, e3[1]--;
                this._model.selectionStart = [i3.start, e3[1]], this._model.selectionStartLength = i3.length;
              }
            }
            _selectToWordAt(e3) {
              const t3 = this._getWordAt(e3, true);
              if (t3) {
                let i3 = e3[1];
                for (; t3.start < 0; ) t3.start += this._bufferService.cols, i3--;
                if (!this._model.areSelectionValuesReversed()) for (; t3.start + t3.length > this._bufferService.cols; ) t3.length -= this._bufferService.cols, i3++;
                this._model.selectionEnd = [this._model.areSelectionValuesReversed() ? t3.start : t3.start + t3.length, i3];
              }
            }
            _isCharWordSeparator(e3) {
              return 0 !== e3.getWidth() && this._optionsService.rawOptions.wordSeparator.indexOf(e3.getChars()) >= 0;
            }
            _selectLineAt(e3) {
              const t3 = this._bufferService.buffer.getWrappedRangeForLine(e3), i3 = { start: { x: 0, y: t3.first }, end: { x: this._bufferService.cols - 1, y: t3.last } };
              this._model.selectionStart = [0, t3.first], this._model.selectionEnd = void 0, this._model.selectionStartLength = (0, _.getRangeLength)(i3, this._bufferService.cols);
            }
          };
          t2.SelectionService = g = s2([r(3, f.IBufferService), r(4, f.ICoreService), r(5, h.IMouseService), r(6, f.IOptionsService), r(7, h.IRenderService), r(8, h.ICoreBrowserService)], g);
        }, 4725: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.ILinkProviderService = t2.IThemeService = t2.ICharacterJoinerService = t2.ISelectionService = t2.IRenderService = t2.IMouseService = t2.ICoreBrowserService = t2.ICharSizeService = void 0;
          const s2 = i2(8343);
          t2.ICharSizeService = (0, s2.createDecorator)("CharSizeService"), t2.ICoreBrowserService = (0, s2.createDecorator)("CoreBrowserService"), t2.IMouseService = (0, s2.createDecorator)("MouseService"), t2.IRenderService = (0, s2.createDecorator)("RenderService"), t2.ISelectionService = (0, s2.createDecorator)("SelectionService"), t2.ICharacterJoinerService = (0, s2.createDecorator)("CharacterJoinerService"), t2.IThemeService = (0, s2.createDecorator)("ThemeService"), t2.ILinkProviderService = (0, s2.createDecorator)("LinkProviderService");
        }, 6731: function(e2, t2, i2) {
          var s2 = this && this.__decorate || function(e3, t3, i3, s3) {
            var r2, n2 = arguments.length, o2 = n2 < 3 ? t3 : null === s3 ? s3 = Object.getOwnPropertyDescriptor(t3, i3) : s3;
            if ("object" == typeof Reflect && "function" == typeof Reflect.decorate) o2 = Reflect.decorate(e3, t3, i3, s3);
            else for (var a2 = e3.length - 1; a2 >= 0; a2--) (r2 = e3[a2]) && (o2 = (n2 < 3 ? r2(o2) : n2 > 3 ? r2(t3, i3, o2) : r2(t3, i3)) || o2);
            return n2 > 3 && o2 && Object.defineProperty(t3, i3, o2), o2;
          }, r = this && this.__param || function(e3, t3) {
            return function(i3, s3) {
              t3(i3, s3, e3);
            };
          };
          Object.defineProperty(t2, "__esModule", { value: true }), t2.ThemeService = t2.DEFAULT_ANSI_COLORS = void 0;
          const n = i2(7239), o = i2(8055), a = i2(8460), h = i2(844), c = i2(2585), l = o.css.toColor("#ffffff"), d = o.css.toColor("#000000"), _ = o.css.toColor("#ffffff"), u = o.css.toColor("#000000"), f = { css: "rgba(255, 255, 255, 0.3)", rgba: 4294967117 };
          t2.DEFAULT_ANSI_COLORS = Object.freeze((() => {
            const e3 = [o.css.toColor("#2e3436"), o.css.toColor("#cc0000"), o.css.toColor("#4e9a06"), o.css.toColor("#c4a000"), o.css.toColor("#3465a4"), o.css.toColor("#75507b"), o.css.toColor("#06989a"), o.css.toColor("#d3d7cf"), o.css.toColor("#555753"), o.css.toColor("#ef2929"), o.css.toColor("#8ae234"), o.css.toColor("#fce94f"), o.css.toColor("#729fcf"), o.css.toColor("#ad7fa8"), o.css.toColor("#34e2e2"), o.css.toColor("#eeeeec")], t3 = [0, 95, 135, 175, 215, 255];
            for (let i3 = 0; i3 < 216; i3++) {
              const s3 = t3[i3 / 36 % 6 | 0], r2 = t3[i3 / 6 % 6 | 0], n2 = t3[i3 % 6];
              e3.push({ css: o.channels.toCss(s3, r2, n2), rgba: o.channels.toRgba(s3, r2, n2) });
            }
            for (let t4 = 0; t4 < 24; t4++) {
              const i3 = 8 + 10 * t4;
              e3.push({ css: o.channels.toCss(i3, i3, i3), rgba: o.channels.toRgba(i3, i3, i3) });
            }
            return e3;
          })());
          let v = t2.ThemeService = class extends h.Disposable {
            get colors() {
              return this._colors;
            }
            constructor(e3) {
              super(), this._optionsService = e3, this._contrastCache = new n.ColorContrastCache(), this._halfContrastCache = new n.ColorContrastCache(), this._onChangeColors = this.register(new a.EventEmitter()), this.onChangeColors = this._onChangeColors.event, this._colors = { foreground: l, background: d, cursor: _, cursorAccent: u, selectionForeground: void 0, selectionBackgroundTransparent: f, selectionBackgroundOpaque: o.color.blend(d, f), selectionInactiveBackgroundTransparent: f, selectionInactiveBackgroundOpaque: o.color.blend(d, f), ansi: t2.DEFAULT_ANSI_COLORS.slice(), contrastCache: this._contrastCache, halfContrastCache: this._halfContrastCache }, this._updateRestoreColors(), this._setTheme(this._optionsService.rawOptions.theme), this.register(this._optionsService.onSpecificOptionChange("minimumContrastRatio", (() => this._contrastCache.clear()))), this.register(this._optionsService.onSpecificOptionChange("theme", (() => this._setTheme(this._optionsService.rawOptions.theme))));
            }
            _setTheme(e3 = {}) {
              const i3 = this._colors;
              if (i3.foreground = p(e3.foreground, l), i3.background = p(e3.background, d), i3.cursor = p(e3.cursor, _), i3.cursorAccent = p(e3.cursorAccent, u), i3.selectionBackgroundTransparent = p(e3.selectionBackground, f), i3.selectionBackgroundOpaque = o.color.blend(i3.background, i3.selectionBackgroundTransparent), i3.selectionInactiveBackgroundTransparent = p(e3.selectionInactiveBackground, i3.selectionBackgroundTransparent), i3.selectionInactiveBackgroundOpaque = o.color.blend(i3.background, i3.selectionInactiveBackgroundTransparent), i3.selectionForeground = e3.selectionForeground ? p(e3.selectionForeground, o.NULL_COLOR) : void 0, i3.selectionForeground === o.NULL_COLOR && (i3.selectionForeground = void 0), o.color.isOpaque(i3.selectionBackgroundTransparent)) {
                const e4 = 0.3;
                i3.selectionBackgroundTransparent = o.color.opacity(i3.selectionBackgroundTransparent, e4);
              }
              if (o.color.isOpaque(i3.selectionInactiveBackgroundTransparent)) {
                const e4 = 0.3;
                i3.selectionInactiveBackgroundTransparent = o.color.opacity(i3.selectionInactiveBackgroundTransparent, e4);
              }
              if (i3.ansi = t2.DEFAULT_ANSI_COLORS.slice(), i3.ansi[0] = p(e3.black, t2.DEFAULT_ANSI_COLORS[0]), i3.ansi[1] = p(e3.red, t2.DEFAULT_ANSI_COLORS[1]), i3.ansi[2] = p(e3.green, t2.DEFAULT_ANSI_COLORS[2]), i3.ansi[3] = p(e3.yellow, t2.DEFAULT_ANSI_COLORS[3]), i3.ansi[4] = p(e3.blue, t2.DEFAULT_ANSI_COLORS[4]), i3.ansi[5] = p(e3.magenta, t2.DEFAULT_ANSI_COLORS[5]), i3.ansi[6] = p(e3.cyan, t2.DEFAULT_ANSI_COLORS[6]), i3.ansi[7] = p(e3.white, t2.DEFAULT_ANSI_COLORS[7]), i3.ansi[8] = p(e3.brightBlack, t2.DEFAULT_ANSI_COLORS[8]), i3.ansi[9] = p(e3.brightRed, t2.DEFAULT_ANSI_COLORS[9]), i3.ansi[10] = p(e3.brightGreen, t2.DEFAULT_ANSI_COLORS[10]), i3.ansi[11] = p(e3.brightYellow, t2.DEFAULT_ANSI_COLORS[11]), i3.ansi[12] = p(e3.brightBlue, t2.DEFAULT_ANSI_COLORS[12]), i3.ansi[13] = p(e3.brightMagenta, t2.DEFAULT_ANSI_COLORS[13]), i3.ansi[14] = p(e3.brightCyan, t2.DEFAULT_ANSI_COLORS[14]), i3.ansi[15] = p(e3.brightWhite, t2.DEFAULT_ANSI_COLORS[15]), e3.extendedAnsi) {
                const s3 = Math.min(i3.ansi.length - 16, e3.extendedAnsi.length);
                for (let r2 = 0; r2 < s3; r2++) i3.ansi[r2 + 16] = p(e3.extendedAnsi[r2], t2.DEFAULT_ANSI_COLORS[r2 + 16]);
              }
              this._contrastCache.clear(), this._halfContrastCache.clear(), this._updateRestoreColors(), this._onChangeColors.fire(this.colors);
            }
            restoreColor(e3) {
              this._restoreColor(e3), this._onChangeColors.fire(this.colors);
            }
            _restoreColor(e3) {
              if (void 0 !== e3) switch (e3) {
                case 256:
                  this._colors.foreground = this._restoreColors.foreground;
                  break;
                case 257:
                  this._colors.background = this._restoreColors.background;
                  break;
                case 258:
                  this._colors.cursor = this._restoreColors.cursor;
                  break;
                default:
                  this._colors.ansi[e3] = this._restoreColors.ansi[e3];
              }
              else for (let e4 = 0; e4 < this._restoreColors.ansi.length; ++e4) this._colors.ansi[e4] = this._restoreColors.ansi[e4];
            }
            modifyColors(e3) {
              e3(this._colors), this._onChangeColors.fire(this.colors);
            }
            _updateRestoreColors() {
              this._restoreColors = { foreground: this._colors.foreground, background: this._colors.background, cursor: this._colors.cursor, ansi: this._colors.ansi.slice() };
            }
          };
          function p(e3, t3) {
            if (void 0 !== e3) try {
              return o.css.toColor(e3);
            } catch {
            }
            return t3;
          }
          t2.ThemeService = v = s2([r(0, c.IOptionsService)], v);
        }, 6349: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.CircularList = void 0;
          const s2 = i2(8460), r = i2(844);
          class n extends r.Disposable {
            constructor(e3) {
              super(), this._maxLength = e3, this.onDeleteEmitter = this.register(new s2.EventEmitter()), this.onDelete = this.onDeleteEmitter.event, this.onInsertEmitter = this.register(new s2.EventEmitter()), this.onInsert = this.onInsertEmitter.event, this.onTrimEmitter = this.register(new s2.EventEmitter()), this.onTrim = this.onTrimEmitter.event, this._array = new Array(this._maxLength), this._startIndex = 0, this._length = 0;
            }
            get maxLength() {
              return this._maxLength;
            }
            set maxLength(e3) {
              if (this._maxLength === e3) return;
              const t3 = new Array(e3);
              for (let i3 = 0; i3 < Math.min(e3, this.length); i3++) t3[i3] = this._array[this._getCyclicIndex(i3)];
              this._array = t3, this._maxLength = e3, this._startIndex = 0;
            }
            get length() {
              return this._length;
            }
            set length(e3) {
              if (e3 > this._length) for (let t3 = this._length; t3 < e3; t3++) this._array[t3] = void 0;
              this._length = e3;
            }
            get(e3) {
              return this._array[this._getCyclicIndex(e3)];
            }
            set(e3, t3) {
              this._array[this._getCyclicIndex(e3)] = t3;
            }
            push(e3) {
              this._array[this._getCyclicIndex(this._length)] = e3, this._length === this._maxLength ? (this._startIndex = ++this._startIndex % this._maxLength, this.onTrimEmitter.fire(1)) : this._length++;
            }
            recycle() {
              if (this._length !== this._maxLength) throw new Error("Can only recycle when the buffer is full");
              return this._startIndex = ++this._startIndex % this._maxLength, this.onTrimEmitter.fire(1), this._array[this._getCyclicIndex(this._length - 1)];
            }
            get isFull() {
              return this._length === this._maxLength;
            }
            pop() {
              return this._array[this._getCyclicIndex(this._length-- - 1)];
            }
            splice(e3, t3, ...i3) {
              if (t3) {
                for (let i4 = e3; i4 < this._length - t3; i4++) this._array[this._getCyclicIndex(i4)] = this._array[this._getCyclicIndex(i4 + t3)];
                this._length -= t3, this.onDeleteEmitter.fire({ index: e3, amount: t3 });
              }
              for (let t4 = this._length - 1; t4 >= e3; t4--) this._array[this._getCyclicIndex(t4 + i3.length)] = this._array[this._getCyclicIndex(t4)];
              for (let t4 = 0; t4 < i3.length; t4++) this._array[this._getCyclicIndex(e3 + t4)] = i3[t4];
              if (i3.length && this.onInsertEmitter.fire({ index: e3, amount: i3.length }), this._length + i3.length > this._maxLength) {
                const e4 = this._length + i3.length - this._maxLength;
                this._startIndex += e4, this._length = this._maxLength, this.onTrimEmitter.fire(e4);
              } else this._length += i3.length;
            }
            trimStart(e3) {
              e3 > this._length && (e3 = this._length), this._startIndex += e3, this._length -= e3, this.onTrimEmitter.fire(e3);
            }
            shiftElements(e3, t3, i3) {
              if (!(t3 <= 0)) {
                if (e3 < 0 || e3 >= this._length) throw new Error("start argument out of range");
                if (e3 + i3 < 0) throw new Error("Cannot shift elements in list beyond index 0");
                if (i3 > 0) {
                  for (let s4 = t3 - 1; s4 >= 0; s4--) this.set(e3 + s4 + i3, this.get(e3 + s4));
                  const s3 = e3 + t3 + i3 - this._length;
                  if (s3 > 0) for (this._length += s3; this._length > this._maxLength; ) this._length--, this._startIndex++, this.onTrimEmitter.fire(1);
                } else for (let s3 = 0; s3 < t3; s3++) this.set(e3 + s3 + i3, this.get(e3 + s3));
              }
            }
            _getCyclicIndex(e3) {
              return (this._startIndex + e3) % this._maxLength;
            }
          }
          t2.CircularList = n;
        }, 1439: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.clone = void 0, t2.clone = function e3(t3, i2 = 5) {
            if ("object" != typeof t3) return t3;
            const s2 = Array.isArray(t3) ? [] : {};
            for (const r in t3) s2[r] = i2 <= 1 ? t3[r] : t3[r] && e3(t3[r], i2 - 1);
            return s2;
          };
        }, 8055: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.contrastRatio = t2.toPaddedHex = t2.rgba = t2.rgb = t2.css = t2.color = t2.channels = t2.NULL_COLOR = void 0;
          let i2 = 0, s2 = 0, r = 0, n = 0;
          var o, a, h, c, l;
          function d(e3) {
            const t3 = e3.toString(16);
            return t3.length < 2 ? "0" + t3 : t3;
          }
          function _(e3, t3) {
            return e3 < t3 ? (t3 + 0.05) / (e3 + 0.05) : (e3 + 0.05) / (t3 + 0.05);
          }
          t2.NULL_COLOR = { css: "#00000000", rgba: 0 }, (function(e3) {
            e3.toCss = function(e4, t3, i3, s3) {
              return void 0 !== s3 ? `#${d(e4)}${d(t3)}${d(i3)}${d(s3)}` : `#${d(e4)}${d(t3)}${d(i3)}`;
            }, e3.toRgba = function(e4, t3, i3, s3 = 255) {
              return (e4 << 24 | t3 << 16 | i3 << 8 | s3) >>> 0;
            }, e3.toColor = function(t3, i3, s3, r2) {
              return { css: e3.toCss(t3, i3, s3, r2), rgba: e3.toRgba(t3, i3, s3, r2) };
            };
          })(o || (t2.channels = o = {})), (function(e3) {
            function t3(e4, t4) {
              return n = Math.round(255 * t4), [i2, s2, r] = l.toChannels(e4.rgba), { css: o.toCss(i2, s2, r, n), rgba: o.toRgba(i2, s2, r, n) };
            }
            e3.blend = function(e4, t4) {
              if (n = (255 & t4.rgba) / 255, 1 === n) return { css: t4.css, rgba: t4.rgba };
              const a2 = t4.rgba >> 24 & 255, h2 = t4.rgba >> 16 & 255, c2 = t4.rgba >> 8 & 255, l2 = e4.rgba >> 24 & 255, d2 = e4.rgba >> 16 & 255, _2 = e4.rgba >> 8 & 255;
              return i2 = l2 + Math.round((a2 - l2) * n), s2 = d2 + Math.round((h2 - d2) * n), r = _2 + Math.round((c2 - _2) * n), { css: o.toCss(i2, s2, r), rgba: o.toRgba(i2, s2, r) };
            }, e3.isOpaque = function(e4) {
              return 255 == (255 & e4.rgba);
            }, e3.ensureContrastRatio = function(e4, t4, i3) {
              const s3 = l.ensureContrastRatio(e4.rgba, t4.rgba, i3);
              if (s3) return o.toColor(s3 >> 24 & 255, s3 >> 16 & 255, s3 >> 8 & 255);
            }, e3.opaque = function(e4) {
              const t4 = (255 | e4.rgba) >>> 0;
              return [i2, s2, r] = l.toChannels(t4), { css: o.toCss(i2, s2, r), rgba: t4 };
            }, e3.opacity = t3, e3.multiplyOpacity = function(e4, i3) {
              return n = 255 & e4.rgba, t3(e4, n * i3 / 255);
            }, e3.toColorRGB = function(e4) {
              return [e4.rgba >> 24 & 255, e4.rgba >> 16 & 255, e4.rgba >> 8 & 255];
            };
          })(a || (t2.color = a = {})), (function(e3) {
            let t3, a2;
            try {
              const e4 = document.createElement("canvas");
              e4.width = 1, e4.height = 1;
              const i3 = e4.getContext("2d", { willReadFrequently: true });
              i3 && (t3 = i3, t3.globalCompositeOperation = "copy", a2 = t3.createLinearGradient(0, 0, 1, 1));
            } catch {
            }
            e3.toColor = function(e4) {
              if (e4.match(/#[\da-f]{3,8}/i)) switch (e4.length) {
                case 4:
                  return i2 = parseInt(e4.slice(1, 2).repeat(2), 16), s2 = parseInt(e4.slice(2, 3).repeat(2), 16), r = parseInt(e4.slice(3, 4).repeat(2), 16), o.toColor(i2, s2, r);
                case 5:
                  return i2 = parseInt(e4.slice(1, 2).repeat(2), 16), s2 = parseInt(e4.slice(2, 3).repeat(2), 16), r = parseInt(e4.slice(3, 4).repeat(2), 16), n = parseInt(e4.slice(4, 5).repeat(2), 16), o.toColor(i2, s2, r, n);
                case 7:
                  return { css: e4, rgba: (parseInt(e4.slice(1), 16) << 8 | 255) >>> 0 };
                case 9:
                  return { css: e4, rgba: parseInt(e4.slice(1), 16) >>> 0 };
              }
              const h2 = e4.match(/rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(,\s*(0|1|\d?\.(\d+))\s*)?\)/);
              if (h2) return i2 = parseInt(h2[1]), s2 = parseInt(h2[2]), r = parseInt(h2[3]), n = Math.round(255 * (void 0 === h2[5] ? 1 : parseFloat(h2[5]))), o.toColor(i2, s2, r, n);
              if (!t3 || !a2) throw new Error("css.toColor: Unsupported css format");
              if (t3.fillStyle = a2, t3.fillStyle = e4, "string" != typeof t3.fillStyle) throw new Error("css.toColor: Unsupported css format");
              if (t3.fillRect(0, 0, 1, 1), [i2, s2, r, n] = t3.getImageData(0, 0, 1, 1).data, 255 !== n) throw new Error("css.toColor: Unsupported css format");
              return { rgba: o.toRgba(i2, s2, r, n), css: e4 };
            };
          })(h || (t2.css = h = {})), (function(e3) {
            function t3(e4, t4, i3) {
              const s3 = e4 / 255, r2 = t4 / 255, n2 = i3 / 255;
              return 0.2126 * (s3 <= 0.03928 ? s3 / 12.92 : Math.pow((s3 + 0.055) / 1.055, 2.4)) + 0.7152 * (r2 <= 0.03928 ? r2 / 12.92 : Math.pow((r2 + 0.055) / 1.055, 2.4)) + 0.0722 * (n2 <= 0.03928 ? n2 / 12.92 : Math.pow((n2 + 0.055) / 1.055, 2.4));
            }
            e3.relativeLuminance = function(e4) {
              return t3(e4 >> 16 & 255, e4 >> 8 & 255, 255 & e4);
            }, e3.relativeLuminance2 = t3;
          })(c || (t2.rgb = c = {})), (function(e3) {
            function t3(e4, t4, i3) {
              const s3 = e4 >> 24 & 255, r2 = e4 >> 16 & 255, n2 = e4 >> 8 & 255;
              let o2 = t4 >> 24 & 255, a3 = t4 >> 16 & 255, h2 = t4 >> 8 & 255, l2 = _(c.relativeLuminance2(o2, a3, h2), c.relativeLuminance2(s3, r2, n2));
              for (; l2 < i3 && (o2 > 0 || a3 > 0 || h2 > 0); ) o2 -= Math.max(0, Math.ceil(0.1 * o2)), a3 -= Math.max(0, Math.ceil(0.1 * a3)), h2 -= Math.max(0, Math.ceil(0.1 * h2)), l2 = _(c.relativeLuminance2(o2, a3, h2), c.relativeLuminance2(s3, r2, n2));
              return (o2 << 24 | a3 << 16 | h2 << 8 | 255) >>> 0;
            }
            function a2(e4, t4, i3) {
              const s3 = e4 >> 24 & 255, r2 = e4 >> 16 & 255, n2 = e4 >> 8 & 255;
              let o2 = t4 >> 24 & 255, a3 = t4 >> 16 & 255, h2 = t4 >> 8 & 255, l2 = _(c.relativeLuminance2(o2, a3, h2), c.relativeLuminance2(s3, r2, n2));
              for (; l2 < i3 && (o2 < 255 || a3 < 255 || h2 < 255); ) o2 = Math.min(255, o2 + Math.ceil(0.1 * (255 - o2))), a3 = Math.min(255, a3 + Math.ceil(0.1 * (255 - a3))), h2 = Math.min(255, h2 + Math.ceil(0.1 * (255 - h2))), l2 = _(c.relativeLuminance2(o2, a3, h2), c.relativeLuminance2(s3, r2, n2));
              return (o2 << 24 | a3 << 16 | h2 << 8 | 255) >>> 0;
            }
            e3.blend = function(e4, t4) {
              if (n = (255 & t4) / 255, 1 === n) return t4;
              const a3 = t4 >> 24 & 255, h2 = t4 >> 16 & 255, c2 = t4 >> 8 & 255, l2 = e4 >> 24 & 255, d2 = e4 >> 16 & 255, _2 = e4 >> 8 & 255;
              return i2 = l2 + Math.round((a3 - l2) * n), s2 = d2 + Math.round((h2 - d2) * n), r = _2 + Math.round((c2 - _2) * n), o.toRgba(i2, s2, r);
            }, e3.ensureContrastRatio = function(e4, i3, s3) {
              const r2 = c.relativeLuminance(e4 >> 8), n2 = c.relativeLuminance(i3 >> 8);
              if (_(r2, n2) < s3) {
                if (n2 < r2) {
                  const n3 = t3(e4, i3, s3), o3 = _(r2, c.relativeLuminance(n3 >> 8));
                  if (o3 < s3) {
                    const t4 = a2(e4, i3, s3);
                    return o3 > _(r2, c.relativeLuminance(t4 >> 8)) ? n3 : t4;
                  }
                  return n3;
                }
                const o2 = a2(e4, i3, s3), h2 = _(r2, c.relativeLuminance(o2 >> 8));
                if (h2 < s3) {
                  const n3 = t3(e4, i3, s3);
                  return h2 > _(r2, c.relativeLuminance(n3 >> 8)) ? o2 : n3;
                }
                return o2;
              }
            }, e3.reduceLuminance = t3, e3.increaseLuminance = a2, e3.toChannels = function(e4) {
              return [e4 >> 24 & 255, e4 >> 16 & 255, e4 >> 8 & 255, 255 & e4];
            };
          })(l || (t2.rgba = l = {})), t2.toPaddedHex = d, t2.contrastRatio = _;
        }, 8969: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.CoreTerminal = void 0;
          const s2 = i2(844), r = i2(2585), n = i2(4348), o = i2(7866), a = i2(744), h = i2(7302), c = i2(6975), l = i2(8460), d = i2(1753), _ = i2(1480), u = i2(7994), f = i2(9282), v = i2(5435), p = i2(5981), g = i2(2660);
          let m = false;
          class S extends s2.Disposable {
            get onScroll() {
              return this._onScrollApi || (this._onScrollApi = this.register(new l.EventEmitter()), this._onScroll.event(((e3) => {
                this._onScrollApi?.fire(e3.position);
              }))), this._onScrollApi.event;
            }
            get cols() {
              return this._bufferService.cols;
            }
            get rows() {
              return this._bufferService.rows;
            }
            get buffers() {
              return this._bufferService.buffers;
            }
            get options() {
              return this.optionsService.options;
            }
            set options(e3) {
              for (const t3 in e3) this.optionsService.options[t3] = e3[t3];
            }
            constructor(e3) {
              super(), this._windowsWrappingHeuristics = this.register(new s2.MutableDisposable()), this._onBinary = this.register(new l.EventEmitter()), this.onBinary = this._onBinary.event, this._onData = this.register(new l.EventEmitter()), this.onData = this._onData.event, this._onLineFeed = this.register(new l.EventEmitter()), this.onLineFeed = this._onLineFeed.event, this._onResize = this.register(new l.EventEmitter()), this.onResize = this._onResize.event, this._onWriteParsed = this.register(new l.EventEmitter()), this.onWriteParsed = this._onWriteParsed.event, this._onScroll = this.register(new l.EventEmitter()), this._instantiationService = new n.InstantiationService(), this.optionsService = this.register(new h.OptionsService(e3)), this._instantiationService.setService(r.IOptionsService, this.optionsService), this._bufferService = this.register(this._instantiationService.createInstance(a.BufferService)), this._instantiationService.setService(r.IBufferService, this._bufferService), this._logService = this.register(this._instantiationService.createInstance(o.LogService)), this._instantiationService.setService(r.ILogService, this._logService), this.coreService = this.register(this._instantiationService.createInstance(c.CoreService)), this._instantiationService.setService(r.ICoreService, this.coreService), this.coreMouseService = this.register(this._instantiationService.createInstance(d.CoreMouseService)), this._instantiationService.setService(r.ICoreMouseService, this.coreMouseService), this.unicodeService = this.register(this._instantiationService.createInstance(_.UnicodeService)), this._instantiationService.setService(r.IUnicodeService, this.unicodeService), this._charsetService = this._instantiationService.createInstance(u.CharsetService), this._instantiationService.setService(r.ICharsetService, this._charsetService), this._oscLinkService = this._instantiationService.createInstance(g.OscLinkService), this._instantiationService.setService(r.IOscLinkService, this._oscLinkService), this._inputHandler = this.register(new v.InputHandler(this._bufferService, this._charsetService, this.coreService, this._logService, this.optionsService, this._oscLinkService, this.coreMouseService, this.unicodeService)), this.register((0, l.forwardEvent)(this._inputHandler.onLineFeed, this._onLineFeed)), this.register(this._inputHandler), this.register((0, l.forwardEvent)(this._bufferService.onResize, this._onResize)), this.register((0, l.forwardEvent)(this.coreService.onData, this._onData)), this.register((0, l.forwardEvent)(this.coreService.onBinary, this._onBinary)), this.register(this.coreService.onRequestScrollToBottom((() => this.scrollToBottom()))), this.register(this.coreService.onUserInput((() => this._writeBuffer.handleUserInput()))), this.register(this.optionsService.onMultipleOptionChange(["windowsMode", "windowsPty"], (() => this._handleWindowsPtyOptionChange()))), this.register(this._bufferService.onScroll(((e4) => {
                this._onScroll.fire({ position: this._bufferService.buffer.ydisp, source: 0 }), this._inputHandler.markRangeDirty(this._bufferService.buffer.scrollTop, this._bufferService.buffer.scrollBottom);
              }))), this.register(this._inputHandler.onScroll(((e4) => {
                this._onScroll.fire({ position: this._bufferService.buffer.ydisp, source: 0 }), this._inputHandler.markRangeDirty(this._bufferService.buffer.scrollTop, this._bufferService.buffer.scrollBottom);
              }))), this._writeBuffer = this.register(new p.WriteBuffer(((e4, t3) => this._inputHandler.parse(e4, t3)))), this.register((0, l.forwardEvent)(this._writeBuffer.onWriteParsed, this._onWriteParsed));
            }
            write(e3, t3) {
              this._writeBuffer.write(e3, t3);
            }
            writeSync(e3, t3) {
              this._logService.logLevel <= r.LogLevelEnum.WARN && !m && (this._logService.warn("writeSync is unreliable and will be removed soon."), m = true), this._writeBuffer.writeSync(e3, t3);
            }
            input(e3, t3 = true) {
              this.coreService.triggerDataEvent(e3, t3);
            }
            resize(e3, t3) {
              isNaN(e3) || isNaN(t3) || (e3 = Math.max(e3, a.MINIMUM_COLS), t3 = Math.max(t3, a.MINIMUM_ROWS), this._bufferService.resize(e3, t3));
            }
            scroll(e3, t3 = false) {
              this._bufferService.scroll(e3, t3);
            }
            scrollLines(e3, t3, i3) {
              this._bufferService.scrollLines(e3, t3, i3);
            }
            scrollPages(e3) {
              this.scrollLines(e3 * (this.rows - 1));
            }
            scrollToTop() {
              this.scrollLines(-this._bufferService.buffer.ydisp);
            }
            scrollToBottom() {
              this.scrollLines(this._bufferService.buffer.ybase - this._bufferService.buffer.ydisp);
            }
            scrollToLine(e3) {
              const t3 = e3 - this._bufferService.buffer.ydisp;
              0 !== t3 && this.scrollLines(t3);
            }
            registerEscHandler(e3, t3) {
              return this._inputHandler.registerEscHandler(e3, t3);
            }
            registerDcsHandler(e3, t3) {
              return this._inputHandler.registerDcsHandler(e3, t3);
            }
            registerCsiHandler(e3, t3) {
              return this._inputHandler.registerCsiHandler(e3, t3);
            }
            registerOscHandler(e3, t3) {
              return this._inputHandler.registerOscHandler(e3, t3);
            }
            _setup() {
              this._handleWindowsPtyOptionChange();
            }
            reset() {
              this._inputHandler.reset(), this._bufferService.reset(), this._charsetService.reset(), this.coreService.reset(), this.coreMouseService.reset();
            }
            _handleWindowsPtyOptionChange() {
              let e3 = false;
              const t3 = this.optionsService.rawOptions.windowsPty;
              t3 && void 0 !== t3.buildNumber && void 0 !== t3.buildNumber ? e3 = !!("conpty" === t3.backend && t3.buildNumber < 21376) : this.optionsService.rawOptions.windowsMode && (e3 = true), e3 ? this._enableWindowsWrappingHeuristics() : this._windowsWrappingHeuristics.clear();
            }
            _enableWindowsWrappingHeuristics() {
              if (!this._windowsWrappingHeuristics.value) {
                const e3 = [];
                e3.push(this.onLineFeed(f.updateWindowsModeWrappedState.bind(null, this._bufferService))), e3.push(this.registerCsiHandler({ final: "H" }, (() => ((0, f.updateWindowsModeWrappedState)(this._bufferService), false)))), this._windowsWrappingHeuristics.value = (0, s2.toDisposable)((() => {
                  for (const t3 of e3) t3.dispose();
                }));
              }
            }
          }
          t2.CoreTerminal = S;
        }, 8460: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.runAndSubscribe = t2.forwardEvent = t2.EventEmitter = void 0, t2.EventEmitter = class {
            constructor() {
              this._listeners = [], this._disposed = false;
            }
            get event() {
              return this._event || (this._event = (e3) => (this._listeners.push(e3), { dispose: () => {
                if (!this._disposed) {
                  for (let t3 = 0; t3 < this._listeners.length; t3++) if (this._listeners[t3] === e3) return void this._listeners.splice(t3, 1);
                }
              } })), this._event;
            }
            fire(e3, t3) {
              const i2 = [];
              for (let e4 = 0; e4 < this._listeners.length; e4++) i2.push(this._listeners[e4]);
              for (let s2 = 0; s2 < i2.length; s2++) i2[s2].call(void 0, e3, t3);
            }
            dispose() {
              this.clearListeners(), this._disposed = true;
            }
            clearListeners() {
              this._listeners && (this._listeners.length = 0);
            }
          }, t2.forwardEvent = function(e3, t3) {
            return e3(((e4) => t3.fire(e4)));
          }, t2.runAndSubscribe = function(e3, t3) {
            return t3(void 0), e3(((e4) => t3(e4)));
          };
        }, 5435: function(e2, t2, i2) {
          var s2 = this && this.__decorate || function(e3, t3, i3, s3) {
            var r2, n2 = arguments.length, o2 = n2 < 3 ? t3 : null === s3 ? s3 = Object.getOwnPropertyDescriptor(t3, i3) : s3;
            if ("object" == typeof Reflect && "function" == typeof Reflect.decorate) o2 = Reflect.decorate(e3, t3, i3, s3);
            else for (var a2 = e3.length - 1; a2 >= 0; a2--) (r2 = e3[a2]) && (o2 = (n2 < 3 ? r2(o2) : n2 > 3 ? r2(t3, i3, o2) : r2(t3, i3)) || o2);
            return n2 > 3 && o2 && Object.defineProperty(t3, i3, o2), o2;
          }, r = this && this.__param || function(e3, t3) {
            return function(i3, s3) {
              t3(i3, s3, e3);
            };
          };
          Object.defineProperty(t2, "__esModule", { value: true }), t2.InputHandler = t2.WindowsOptionsReportType = void 0;
          const n = i2(2584), o = i2(7116), a = i2(2015), h = i2(844), c = i2(482), l = i2(8437), d = i2(8460), _ = i2(643), u = i2(511), f = i2(3734), v = i2(2585), p = i2(1480), g = i2(6242), m = i2(6351), S = i2(5941), C = { "(": 0, ")": 1, "*": 2, "+": 3, "-": 1, ".": 2 }, b = 131072;
          function w(e3, t3) {
            if (e3 > 24) return t3.setWinLines || false;
            switch (e3) {
              case 1:
                return !!t3.restoreWin;
              case 2:
                return !!t3.minimizeWin;
              case 3:
                return !!t3.setWinPosition;
              case 4:
                return !!t3.setWinSizePixels;
              case 5:
                return !!t3.raiseWin;
              case 6:
                return !!t3.lowerWin;
              case 7:
                return !!t3.refreshWin;
              case 8:
                return !!t3.setWinSizeChars;
              case 9:
                return !!t3.maximizeWin;
              case 10:
                return !!t3.fullscreenWin;
              case 11:
                return !!t3.getWinState;
              case 13:
                return !!t3.getWinPosition;
              case 14:
                return !!t3.getWinSizePixels;
              case 15:
                return !!t3.getScreenSizePixels;
              case 16:
                return !!t3.getCellSizePixels;
              case 18:
                return !!t3.getWinSizeChars;
              case 19:
                return !!t3.getScreenSizeChars;
              case 20:
                return !!t3.getIconTitle;
              case 21:
                return !!t3.getWinTitle;
              case 22:
                return !!t3.pushTitle;
              case 23:
                return !!t3.popTitle;
              case 24:
                return !!t3.setWinLines;
            }
            return false;
          }
          var y;
          !(function(e3) {
            e3[e3.GET_WIN_SIZE_PIXELS = 0] = "GET_WIN_SIZE_PIXELS", e3[e3.GET_CELL_SIZE_PIXELS = 1] = "GET_CELL_SIZE_PIXELS";
          })(y || (t2.WindowsOptionsReportType = y = {}));
          let E = 0;
          class k extends h.Disposable {
            getAttrData() {
              return this._curAttrData;
            }
            constructor(e3, t3, i3, s3, r2, h2, _2, f2, v2 = new a.EscapeSequenceParser()) {
              super(), this._bufferService = e3, this._charsetService = t3, this._coreService = i3, this._logService = s3, this._optionsService = r2, this._oscLinkService = h2, this._coreMouseService = _2, this._unicodeService = f2, this._parser = v2, this._parseBuffer = new Uint32Array(4096), this._stringDecoder = new c.StringToUtf32(), this._utf8Decoder = new c.Utf8ToUtf32(), this._workCell = new u.CellData(), this._windowTitle = "", this._iconName = "", this._windowTitleStack = [], this._iconNameStack = [], this._curAttrData = l.DEFAULT_ATTR_DATA.clone(), this._eraseAttrDataInternal = l.DEFAULT_ATTR_DATA.clone(), this._onRequestBell = this.register(new d.EventEmitter()), this.onRequestBell = this._onRequestBell.event, this._onRequestRefreshRows = this.register(new d.EventEmitter()), this.onRequestRefreshRows = this._onRequestRefreshRows.event, this._onRequestReset = this.register(new d.EventEmitter()), this.onRequestReset = this._onRequestReset.event, this._onRequestSendFocus = this.register(new d.EventEmitter()), this.onRequestSendFocus = this._onRequestSendFocus.event, this._onRequestSyncScrollBar = this.register(new d.EventEmitter()), this.onRequestSyncScrollBar = this._onRequestSyncScrollBar.event, this._onRequestWindowsOptionsReport = this.register(new d.EventEmitter()), this.onRequestWindowsOptionsReport = this._onRequestWindowsOptionsReport.event, this._onA11yChar = this.register(new d.EventEmitter()), this.onA11yChar = this._onA11yChar.event, this._onA11yTab = this.register(new d.EventEmitter()), this.onA11yTab = this._onA11yTab.event, this._onCursorMove = this.register(new d.EventEmitter()), this.onCursorMove = this._onCursorMove.event, this._onLineFeed = this.register(new d.EventEmitter()), this.onLineFeed = this._onLineFeed.event, this._onScroll = this.register(new d.EventEmitter()), this.onScroll = this._onScroll.event, this._onTitleChange = this.register(new d.EventEmitter()), this.onTitleChange = this._onTitleChange.event, this._onColor = this.register(new d.EventEmitter()), this.onColor = this._onColor.event, this._parseStack = { paused: false, cursorStartX: 0, cursorStartY: 0, decodedLength: 0, position: 0 }, this._specialColors = [256, 257, 258], this.register(this._parser), this._dirtyRowTracker = new L(this._bufferService), this._activeBuffer = this._bufferService.buffer, this.register(this._bufferService.buffers.onBufferActivate(((e4) => this._activeBuffer = e4.activeBuffer))), this._parser.setCsiHandlerFallback(((e4, t4) => {
                this._logService.debug("Unknown CSI code: ", { identifier: this._parser.identToString(e4), params: t4.toArray() });
              })), this._parser.setEscHandlerFallback(((e4) => {
                this._logService.debug("Unknown ESC code: ", { identifier: this._parser.identToString(e4) });
              })), this._parser.setExecuteHandlerFallback(((e4) => {
                this._logService.debug("Unknown EXECUTE code: ", { code: e4 });
              })), this._parser.setOscHandlerFallback(((e4, t4, i4) => {
                this._logService.debug("Unknown OSC code: ", { identifier: e4, action: t4, data: i4 });
              })), this._parser.setDcsHandlerFallback(((e4, t4, i4) => {
                "HOOK" === t4 && (i4 = i4.toArray()), this._logService.debug("Unknown DCS code: ", { identifier: this._parser.identToString(e4), action: t4, payload: i4 });
              })), this._parser.setPrintHandler(((e4, t4, i4) => this.print(e4, t4, i4))), this._parser.registerCsiHandler({ final: "@" }, ((e4) => this.insertChars(e4))), this._parser.registerCsiHandler({ intermediates: " ", final: "@" }, ((e4) => this.scrollLeft(e4))), this._parser.registerCsiHandler({ final: "A" }, ((e4) => this.cursorUp(e4))), this._parser.registerCsiHandler({ intermediates: " ", final: "A" }, ((e4) => this.scrollRight(e4))), this._parser.registerCsiHandler({ final: "B" }, ((e4) => this.cursorDown(e4))), this._parser.registerCsiHandler({ final: "C" }, ((e4) => this.cursorForward(e4))), this._parser.registerCsiHandler({ final: "D" }, ((e4) => this.cursorBackward(e4))), this._parser.registerCsiHandler({ final: "E" }, ((e4) => this.cursorNextLine(e4))), this._parser.registerCsiHandler({ final: "F" }, ((e4) => this.cursorPrecedingLine(e4))), this._parser.registerCsiHandler({ final: "G" }, ((e4) => this.cursorCharAbsolute(e4))), this._parser.registerCsiHandler({ final: "H" }, ((e4) => this.cursorPosition(e4))), this._parser.registerCsiHandler({ final: "I" }, ((e4) => this.cursorForwardTab(e4))), this._parser.registerCsiHandler({ final: "J" }, ((e4) => this.eraseInDisplay(e4, false))), this._parser.registerCsiHandler({ prefix: "?", final: "J" }, ((e4) => this.eraseInDisplay(e4, true))), this._parser.registerCsiHandler({ final: "K" }, ((e4) => this.eraseInLine(e4, false))), this._parser.registerCsiHandler({ prefix: "?", final: "K" }, ((e4) => this.eraseInLine(e4, true))), this._parser.registerCsiHandler({ final: "L" }, ((e4) => this.insertLines(e4))), this._parser.registerCsiHandler({ final: "M" }, ((e4) => this.deleteLines(e4))), this._parser.registerCsiHandler({ final: "P" }, ((e4) => this.deleteChars(e4))), this._parser.registerCsiHandler({ final: "S" }, ((e4) => this.scrollUp(e4))), this._parser.registerCsiHandler({ final: "T" }, ((e4) => this.scrollDown(e4))), this._parser.registerCsiHandler({ final: "X" }, ((e4) => this.eraseChars(e4))), this._parser.registerCsiHandler({ final: "Z" }, ((e4) => this.cursorBackwardTab(e4))), this._parser.registerCsiHandler({ final: "`" }, ((e4) => this.charPosAbsolute(e4))), this._parser.registerCsiHandler({ final: "a" }, ((e4) => this.hPositionRelative(e4))), this._parser.registerCsiHandler({ final: "b" }, ((e4) => this.repeatPrecedingCharacter(e4))), this._parser.registerCsiHandler({ final: "c" }, ((e4) => this.sendDeviceAttributesPrimary(e4))), this._parser.registerCsiHandler({ prefix: ">", final: "c" }, ((e4) => this.sendDeviceAttributesSecondary(e4))), this._parser.registerCsiHandler({ final: "d" }, ((e4) => this.linePosAbsolute(e4))), this._parser.registerCsiHandler({ final: "e" }, ((e4) => this.vPositionRelative(e4))), this._parser.registerCsiHandler({ final: "f" }, ((e4) => this.hVPosition(e4))), this._parser.registerCsiHandler({ final: "g" }, ((e4) => this.tabClear(e4))), this._parser.registerCsiHandler({ final: "h" }, ((e4) => this.setMode(e4))), this._parser.registerCsiHandler({ prefix: "?", final: "h" }, ((e4) => this.setModePrivate(e4))), this._parser.registerCsiHandler({ final: "l" }, ((e4) => this.resetMode(e4))), this._parser.registerCsiHandler({ prefix: "?", final: "l" }, ((e4) => this.resetModePrivate(e4))), this._parser.registerCsiHandler({ final: "m" }, ((e4) => this.charAttributes(e4))), this._parser.registerCsiHandler({ final: "n" }, ((e4) => this.deviceStatus(e4))), this._parser.registerCsiHandler({ prefix: "?", final: "n" }, ((e4) => this.deviceStatusPrivate(e4))), this._parser.registerCsiHandler({ intermediates: "!", final: "p" }, ((e4) => this.softReset(e4))), this._parser.registerCsiHandler({ intermediates: " ", final: "q" }, ((e4) => this.setCursorStyle(e4))), this._parser.registerCsiHandler({ final: "r" }, ((e4) => this.setScrollRegion(e4))), this._parser.registerCsiHandler({ final: "s" }, ((e4) => this.saveCursor(e4))), this._parser.registerCsiHandler({ final: "t" }, ((e4) => this.windowOptions(e4))), this._parser.registerCsiHandler({ final: "u" }, ((e4) => this.restoreCursor(e4))), this._parser.registerCsiHandler({ intermediates: "'", final: "}" }, ((e4) => this.insertColumns(e4))), this._parser.registerCsiHandler({ intermediates: "'", final: "~" }, ((e4) => this.deleteColumns(e4))), this._parser.registerCsiHandler({ intermediates: '"', final: "q" }, ((e4) => this.selectProtected(e4))), this._parser.registerCsiHandler({ intermediates: "$", final: "p" }, ((e4) => this.requestMode(e4, true))), this._parser.registerCsiHandler({ prefix: "?", intermediates: "$", final: "p" }, ((e4) => this.requestMode(e4, false))), this._parser.setExecuteHandler(n.C0.BEL, (() => this.bell())), this._parser.setExecuteHandler(n.C0.LF, (() => this.lineFeed())), this._parser.setExecuteHandler(n.C0.VT, (() => this.lineFeed())), this._parser.setExecuteHandler(n.C0.FF, (() => this.lineFeed())), this._parser.setExecuteHandler(n.C0.CR, (() => this.carriageReturn())), this._parser.setExecuteHandler(n.C0.BS, (() => this.backspace())), this._parser.setExecuteHandler(n.C0.HT, (() => this.tab())), this._parser.setExecuteHandler(n.C0.SO, (() => this.shiftOut())), this._parser.setExecuteHandler(n.C0.SI, (() => this.shiftIn())), this._parser.setExecuteHandler(n.C1.IND, (() => this.index())), this._parser.setExecuteHandler(n.C1.NEL, (() => this.nextLine())), this._parser.setExecuteHandler(n.C1.HTS, (() => this.tabSet())), this._parser.registerOscHandler(0, new g.OscHandler(((e4) => (this.setTitle(e4), this.setIconName(e4), true)))), this._parser.registerOscHandler(1, new g.OscHandler(((e4) => this.setIconName(e4)))), this._parser.registerOscHandler(2, new g.OscHandler(((e4) => this.setTitle(e4)))), this._parser.registerOscHandler(4, new g.OscHandler(((e4) => this.setOrReportIndexedColor(e4)))), this._parser.registerOscHandler(8, new g.OscHandler(((e4) => this.setHyperlink(e4)))), this._parser.registerOscHandler(10, new g.OscHandler(((e4) => this.setOrReportFgColor(e4)))), this._parser.registerOscHandler(11, new g.OscHandler(((e4) => this.setOrReportBgColor(e4)))), this._parser.registerOscHandler(12, new g.OscHandler(((e4) => this.setOrReportCursorColor(e4)))), this._parser.registerOscHandler(104, new g.OscHandler(((e4) => this.restoreIndexedColor(e4)))), this._parser.registerOscHandler(110, new g.OscHandler(((e4) => this.restoreFgColor(e4)))), this._parser.registerOscHandler(111, new g.OscHandler(((e4) => this.restoreBgColor(e4)))), this._parser.registerOscHandler(112, new g.OscHandler(((e4) => this.restoreCursorColor(e4)))), this._parser.registerEscHandler({ final: "7" }, (() => this.saveCursor())), this._parser.registerEscHandler({ final: "8" }, (() => this.restoreCursor())), this._parser.registerEscHandler({ final: "D" }, (() => this.index())), this._parser.registerEscHandler({ final: "E" }, (() => this.nextLine())), this._parser.registerEscHandler({ final: "H" }, (() => this.tabSet())), this._parser.registerEscHandler({ final: "M" }, (() => this.reverseIndex())), this._parser.registerEscHandler({ final: "=" }, (() => this.keypadApplicationMode())), this._parser.registerEscHandler({ final: ">" }, (() => this.keypadNumericMode())), this._parser.registerEscHandler({ final: "c" }, (() => this.fullReset())), this._parser.registerEscHandler({ final: "n" }, (() => this.setgLevel(2))), this._parser.registerEscHandler({ final: "o" }, (() => this.setgLevel(3))), this._parser.registerEscHandler({ final: "|" }, (() => this.setgLevel(3))), this._parser.registerEscHandler({ final: "}" }, (() => this.setgLevel(2))), this._parser.registerEscHandler({ final: "~" }, (() => this.setgLevel(1))), this._parser.registerEscHandler({ intermediates: "%", final: "@" }, (() => this.selectDefaultCharset())), this._parser.registerEscHandler({ intermediates: "%", final: "G" }, (() => this.selectDefaultCharset()));
              for (const e4 in o.CHARSETS) this._parser.registerEscHandler({ intermediates: "(", final: e4 }, (() => this.selectCharset("(" + e4))), this._parser.registerEscHandler({ intermediates: ")", final: e4 }, (() => this.selectCharset(")" + e4))), this._parser.registerEscHandler({ intermediates: "*", final: e4 }, (() => this.selectCharset("*" + e4))), this._parser.registerEscHandler({ intermediates: "+", final: e4 }, (() => this.selectCharset("+" + e4))), this._parser.registerEscHandler({ intermediates: "-", final: e4 }, (() => this.selectCharset("-" + e4))), this._parser.registerEscHandler({ intermediates: ".", final: e4 }, (() => this.selectCharset("." + e4))), this._parser.registerEscHandler({ intermediates: "/", final: e4 }, (() => this.selectCharset("/" + e4)));
              this._parser.registerEscHandler({ intermediates: "#", final: "8" }, (() => this.screenAlignmentPattern())), this._parser.setErrorHandler(((e4) => (this._logService.error("Parsing error: ", e4), e4))), this._parser.registerDcsHandler({ intermediates: "$", final: "q" }, new m.DcsHandler(((e4, t4) => this.requestStatusString(e4, t4))));
            }
            _preserveStack(e3, t3, i3, s3) {
              this._parseStack.paused = true, this._parseStack.cursorStartX = e3, this._parseStack.cursorStartY = t3, this._parseStack.decodedLength = i3, this._parseStack.position = s3;
            }
            _logSlowResolvingAsync(e3) {
              this._logService.logLevel <= v.LogLevelEnum.WARN && Promise.race([e3, new Promise(((e4, t3) => setTimeout((() => t3("#SLOW_TIMEOUT")), 5e3)))]).catch(((e4) => {
                if ("#SLOW_TIMEOUT" !== e4) throw e4;
                console.warn("async parser handler taking longer than 5000 ms");
              }));
            }
            _getCurrentLinkId() {
              return this._curAttrData.extended.urlId;
            }
            parse(e3, t3) {
              let i3, s3 = this._activeBuffer.x, r2 = this._activeBuffer.y, n2 = 0;
              const o2 = this._parseStack.paused;
              if (o2) {
                if (i3 = this._parser.parse(this._parseBuffer, this._parseStack.decodedLength, t3)) return this._logSlowResolvingAsync(i3), i3;
                s3 = this._parseStack.cursorStartX, r2 = this._parseStack.cursorStartY, this._parseStack.paused = false, e3.length > b && (n2 = this._parseStack.position + b);
              }
              if (this._logService.logLevel <= v.LogLevelEnum.DEBUG && this._logService.debug("parsing data" + ("string" == typeof e3 ? ` "${e3}"` : ` "${Array.prototype.map.call(e3, ((e4) => String.fromCharCode(e4))).join("")}"`), "string" == typeof e3 ? e3.split("").map(((e4) => e4.charCodeAt(0))) : e3), this._parseBuffer.length < e3.length && this._parseBuffer.length < b && (this._parseBuffer = new Uint32Array(Math.min(e3.length, b))), o2 || this._dirtyRowTracker.clearRange(), e3.length > b) for (let t4 = n2; t4 < e3.length; t4 += b) {
                const n3 = t4 + b < e3.length ? t4 + b : e3.length, o3 = "string" == typeof e3 ? this._stringDecoder.decode(e3.substring(t4, n3), this._parseBuffer) : this._utf8Decoder.decode(e3.subarray(t4, n3), this._parseBuffer);
                if (i3 = this._parser.parse(this._parseBuffer, o3)) return this._preserveStack(s3, r2, o3, t4), this._logSlowResolvingAsync(i3), i3;
              }
              else if (!o2) {
                const t4 = "string" == typeof e3 ? this._stringDecoder.decode(e3, this._parseBuffer) : this._utf8Decoder.decode(e3, this._parseBuffer);
                if (i3 = this._parser.parse(this._parseBuffer, t4)) return this._preserveStack(s3, r2, t4, 0), this._logSlowResolvingAsync(i3), i3;
              }
              this._activeBuffer.x === s3 && this._activeBuffer.y === r2 || this._onCursorMove.fire();
              const a2 = this._dirtyRowTracker.end + (this._bufferService.buffer.ybase - this._bufferService.buffer.ydisp), h2 = this._dirtyRowTracker.start + (this._bufferService.buffer.ybase - this._bufferService.buffer.ydisp);
              h2 < this._bufferService.rows && this._onRequestRefreshRows.fire(Math.min(h2, this._bufferService.rows - 1), Math.min(a2, this._bufferService.rows - 1));
            }
            print(e3, t3, i3) {
              let s3, r2;
              const n2 = this._charsetService.charset, o2 = this._optionsService.rawOptions.screenReaderMode, a2 = this._bufferService.cols, h2 = this._coreService.decPrivateModes.wraparound, d2 = this._coreService.modes.insertMode, u2 = this._curAttrData;
              let f2 = this._activeBuffer.lines.get(this._activeBuffer.ybase + this._activeBuffer.y);
              this._dirtyRowTracker.markDirty(this._activeBuffer.y), this._activeBuffer.x && i3 - t3 > 0 && 2 === f2.getWidth(this._activeBuffer.x - 1) && f2.setCellFromCodepoint(this._activeBuffer.x - 1, 0, 1, u2);
              let v2 = this._parser.precedingJoinState;
              for (let g2 = t3; g2 < i3; ++g2) {
                if (s3 = e3[g2], s3 < 127 && n2) {
                  const e4 = n2[String.fromCharCode(s3)];
                  e4 && (s3 = e4.charCodeAt(0));
                }
                const t4 = this._unicodeService.charProperties(s3, v2);
                r2 = p.UnicodeService.extractWidth(t4);
                const i4 = p.UnicodeService.extractShouldJoin(t4), m2 = i4 ? p.UnicodeService.extractWidth(v2) : 0;
                if (v2 = t4, o2 && this._onA11yChar.fire((0, c.stringFromCodePoint)(s3)), this._getCurrentLinkId() && this._oscLinkService.addLineToLink(this._getCurrentLinkId(), this._activeBuffer.ybase + this._activeBuffer.y), this._activeBuffer.x + r2 - m2 > a2) {
                  if (h2) {
                    const e4 = f2;
                    let t5 = this._activeBuffer.x - m2;
                    for (this._activeBuffer.x = m2, this._activeBuffer.y++, this._activeBuffer.y === this._activeBuffer.scrollBottom + 1 ? (this._activeBuffer.y--, this._bufferService.scroll(this._eraseAttrData(), true)) : (this._activeBuffer.y >= this._bufferService.rows && (this._activeBuffer.y = this._bufferService.rows - 1), this._activeBuffer.lines.get(this._activeBuffer.ybase + this._activeBuffer.y).isWrapped = true), f2 = this._activeBuffer.lines.get(this._activeBuffer.ybase + this._activeBuffer.y), m2 > 0 && f2 instanceof l.BufferLine && f2.copyCellsFrom(e4, t5, 0, m2, false); t5 < a2; ) e4.setCellFromCodepoint(t5++, 0, 1, u2);
                  } else if (this._activeBuffer.x = a2 - 1, 2 === r2) continue;
                }
                if (i4 && this._activeBuffer.x) {
                  const e4 = f2.getWidth(this._activeBuffer.x - 1) ? 1 : 2;
                  f2.addCodepointToCell(this._activeBuffer.x - e4, s3, r2);
                  for (let e5 = r2 - m2; --e5 >= 0; ) f2.setCellFromCodepoint(this._activeBuffer.x++, 0, 0, u2);
                } else if (d2 && (f2.insertCells(this._activeBuffer.x, r2 - m2, this._activeBuffer.getNullCell(u2)), 2 === f2.getWidth(a2 - 1) && f2.setCellFromCodepoint(a2 - 1, _.NULL_CELL_CODE, _.NULL_CELL_WIDTH, u2)), f2.setCellFromCodepoint(this._activeBuffer.x++, s3, r2, u2), r2 > 0) for (; --r2; ) f2.setCellFromCodepoint(this._activeBuffer.x++, 0, 0, u2);
              }
              this._parser.precedingJoinState = v2, this._activeBuffer.x < a2 && i3 - t3 > 0 && 0 === f2.getWidth(this._activeBuffer.x) && !f2.hasContent(this._activeBuffer.x) && f2.setCellFromCodepoint(this._activeBuffer.x, 0, 1, u2), this._dirtyRowTracker.markDirty(this._activeBuffer.y);
            }
            registerCsiHandler(e3, t3) {
              return "t" !== e3.final || e3.prefix || e3.intermediates ? this._parser.registerCsiHandler(e3, t3) : this._parser.registerCsiHandler(e3, ((e4) => !w(e4.params[0], this._optionsService.rawOptions.windowOptions) || t3(e4)));
            }
            registerDcsHandler(e3, t3) {
              return this._parser.registerDcsHandler(e3, new m.DcsHandler(t3));
            }
            registerEscHandler(e3, t3) {
              return this._parser.registerEscHandler(e3, t3);
            }
            registerOscHandler(e3, t3) {
              return this._parser.registerOscHandler(e3, new g.OscHandler(t3));
            }
            bell() {
              return this._onRequestBell.fire(), true;
            }
            lineFeed() {
              return this._dirtyRowTracker.markDirty(this._activeBuffer.y), this._optionsService.rawOptions.convertEol && (this._activeBuffer.x = 0), this._activeBuffer.y++, this._activeBuffer.y === this._activeBuffer.scrollBottom + 1 ? (this._activeBuffer.y--, this._bufferService.scroll(this._eraseAttrData())) : this._activeBuffer.y >= this._bufferService.rows ? this._activeBuffer.y = this._bufferService.rows - 1 : this._activeBuffer.lines.get(this._activeBuffer.ybase + this._activeBuffer.y).isWrapped = false, this._activeBuffer.x >= this._bufferService.cols && this._activeBuffer.x--, this._dirtyRowTracker.markDirty(this._activeBuffer.y), this._onLineFeed.fire(), true;
            }
            carriageReturn() {
              return this._activeBuffer.x = 0, true;
            }
            backspace() {
              if (!this._coreService.decPrivateModes.reverseWraparound) return this._restrictCursor(), this._activeBuffer.x > 0 && this._activeBuffer.x--, true;
              if (this._restrictCursor(this._bufferService.cols), this._activeBuffer.x > 0) this._activeBuffer.x--;
              else if (0 === this._activeBuffer.x && this._activeBuffer.y > this._activeBuffer.scrollTop && this._activeBuffer.y <= this._activeBuffer.scrollBottom && this._activeBuffer.lines.get(this._activeBuffer.ybase + this._activeBuffer.y)?.isWrapped) {
                this._activeBuffer.lines.get(this._activeBuffer.ybase + this._activeBuffer.y).isWrapped = false, this._activeBuffer.y--, this._activeBuffer.x = this._bufferService.cols - 1;
                const e3 = this._activeBuffer.lines.get(this._activeBuffer.ybase + this._activeBuffer.y);
                e3.hasWidth(this._activeBuffer.x) && !e3.hasContent(this._activeBuffer.x) && this._activeBuffer.x--;
              }
              return this._restrictCursor(), true;
            }
            tab() {
              if (this._activeBuffer.x >= this._bufferService.cols) return true;
              const e3 = this._activeBuffer.x;
              return this._activeBuffer.x = this._activeBuffer.nextStop(), this._optionsService.rawOptions.screenReaderMode && this._onA11yTab.fire(this._activeBuffer.x - e3), true;
            }
            shiftOut() {
              return this._charsetService.setgLevel(1), true;
            }
            shiftIn() {
              return this._charsetService.setgLevel(0), true;
            }
            _restrictCursor(e3 = this._bufferService.cols - 1) {
              this._activeBuffer.x = Math.min(e3, Math.max(0, this._activeBuffer.x)), this._activeBuffer.y = this._coreService.decPrivateModes.origin ? Math.min(this._activeBuffer.scrollBottom, Math.max(this._activeBuffer.scrollTop, this._activeBuffer.y)) : Math.min(this._bufferService.rows - 1, Math.max(0, this._activeBuffer.y)), this._dirtyRowTracker.markDirty(this._activeBuffer.y);
            }
            _setCursor(e3, t3) {
              this._dirtyRowTracker.markDirty(this._activeBuffer.y), this._coreService.decPrivateModes.origin ? (this._activeBuffer.x = e3, this._activeBuffer.y = this._activeBuffer.scrollTop + t3) : (this._activeBuffer.x = e3, this._activeBuffer.y = t3), this._restrictCursor(), this._dirtyRowTracker.markDirty(this._activeBuffer.y);
            }
            _moveCursor(e3, t3) {
              this._restrictCursor(), this._setCursor(this._activeBuffer.x + e3, this._activeBuffer.y + t3);
            }
            cursorUp(e3) {
              const t3 = this._activeBuffer.y - this._activeBuffer.scrollTop;
              return t3 >= 0 ? this._moveCursor(0, -Math.min(t3, e3.params[0] || 1)) : this._moveCursor(0, -(e3.params[0] || 1)), true;
            }
            cursorDown(e3) {
              const t3 = this._activeBuffer.scrollBottom - this._activeBuffer.y;
              return t3 >= 0 ? this._moveCursor(0, Math.min(t3, e3.params[0] || 1)) : this._moveCursor(0, e3.params[0] || 1), true;
            }
            cursorForward(e3) {
              return this._moveCursor(e3.params[0] || 1, 0), true;
            }
            cursorBackward(e3) {
              return this._moveCursor(-(e3.params[0] || 1), 0), true;
            }
            cursorNextLine(e3) {
              return this.cursorDown(e3), this._activeBuffer.x = 0, true;
            }
            cursorPrecedingLine(e3) {
              return this.cursorUp(e3), this._activeBuffer.x = 0, true;
            }
            cursorCharAbsolute(e3) {
              return this._setCursor((e3.params[0] || 1) - 1, this._activeBuffer.y), true;
            }
            cursorPosition(e3) {
              return this._setCursor(e3.length >= 2 ? (e3.params[1] || 1) - 1 : 0, (e3.params[0] || 1) - 1), true;
            }
            charPosAbsolute(e3) {
              return this._setCursor((e3.params[0] || 1) - 1, this._activeBuffer.y), true;
            }
            hPositionRelative(e3) {
              return this._moveCursor(e3.params[0] || 1, 0), true;
            }
            linePosAbsolute(e3) {
              return this._setCursor(this._activeBuffer.x, (e3.params[0] || 1) - 1), true;
            }
            vPositionRelative(e3) {
              return this._moveCursor(0, e3.params[0] || 1), true;
            }
            hVPosition(e3) {
              return this.cursorPosition(e3), true;
            }
            tabClear(e3) {
              const t3 = e3.params[0];
              return 0 === t3 ? delete this._activeBuffer.tabs[this._activeBuffer.x] : 3 === t3 && (this._activeBuffer.tabs = {}), true;
            }
            cursorForwardTab(e3) {
              if (this._activeBuffer.x >= this._bufferService.cols) return true;
              let t3 = e3.params[0] || 1;
              for (; t3--; ) this._activeBuffer.x = this._activeBuffer.nextStop();
              return true;
            }
            cursorBackwardTab(e3) {
              if (this._activeBuffer.x >= this._bufferService.cols) return true;
              let t3 = e3.params[0] || 1;
              for (; t3--; ) this._activeBuffer.x = this._activeBuffer.prevStop();
              return true;
            }
            selectProtected(e3) {
              const t3 = e3.params[0];
              return 1 === t3 && (this._curAttrData.bg |= 536870912), 2 !== t3 && 0 !== t3 || (this._curAttrData.bg &= -536870913), true;
            }
            _eraseInBufferLine(e3, t3, i3, s3 = false, r2 = false) {
              const n2 = this._activeBuffer.lines.get(this._activeBuffer.ybase + e3);
              n2.replaceCells(t3, i3, this._activeBuffer.getNullCell(this._eraseAttrData()), r2), s3 && (n2.isWrapped = false);
            }
            _resetBufferLine(e3, t3 = false) {
              const i3 = this._activeBuffer.lines.get(this._activeBuffer.ybase + e3);
              i3 && (i3.fill(this._activeBuffer.getNullCell(this._eraseAttrData()), t3), this._bufferService.buffer.clearMarkers(this._activeBuffer.ybase + e3), i3.isWrapped = false);
            }
            eraseInDisplay(e3, t3 = false) {
              let i3;
              switch (this._restrictCursor(this._bufferService.cols), e3.params[0]) {
                case 0:
                  for (i3 = this._activeBuffer.y, this._dirtyRowTracker.markDirty(i3), this._eraseInBufferLine(i3++, this._activeBuffer.x, this._bufferService.cols, 0 === this._activeBuffer.x, t3); i3 < this._bufferService.rows; i3++) this._resetBufferLine(i3, t3);
                  this._dirtyRowTracker.markDirty(i3);
                  break;
                case 1:
                  for (i3 = this._activeBuffer.y, this._dirtyRowTracker.markDirty(i3), this._eraseInBufferLine(i3, 0, this._activeBuffer.x + 1, true, t3), this._activeBuffer.x + 1 >= this._bufferService.cols && (this._activeBuffer.lines.get(i3 + 1).isWrapped = false); i3--; ) this._resetBufferLine(i3, t3);
                  this._dirtyRowTracker.markDirty(0);
                  break;
                case 2:
                  for (i3 = this._bufferService.rows, this._dirtyRowTracker.markDirty(i3 - 1); i3--; ) this._resetBufferLine(i3, t3);
                  this._dirtyRowTracker.markDirty(0);
                  break;
                case 3:
                  const e4 = this._activeBuffer.lines.length - this._bufferService.rows;
                  e4 > 0 && (this._activeBuffer.lines.trimStart(e4), this._activeBuffer.ybase = Math.max(this._activeBuffer.ybase - e4, 0), this._activeBuffer.ydisp = Math.max(this._activeBuffer.ydisp - e4, 0), this._onScroll.fire(0));
              }
              return true;
            }
            eraseInLine(e3, t3 = false) {
              switch (this._restrictCursor(this._bufferService.cols), e3.params[0]) {
                case 0:
                  this._eraseInBufferLine(this._activeBuffer.y, this._activeBuffer.x, this._bufferService.cols, 0 === this._activeBuffer.x, t3);
                  break;
                case 1:
                  this._eraseInBufferLine(this._activeBuffer.y, 0, this._activeBuffer.x + 1, false, t3);
                  break;
                case 2:
                  this._eraseInBufferLine(this._activeBuffer.y, 0, this._bufferService.cols, true, t3);
              }
              return this._dirtyRowTracker.markDirty(this._activeBuffer.y), true;
            }
            insertLines(e3) {
              this._restrictCursor();
              let t3 = e3.params[0] || 1;
              if (this._activeBuffer.y > this._activeBuffer.scrollBottom || this._activeBuffer.y < this._activeBuffer.scrollTop) return true;
              const i3 = this._activeBuffer.ybase + this._activeBuffer.y, s3 = this._bufferService.rows - 1 - this._activeBuffer.scrollBottom, r2 = this._bufferService.rows - 1 + this._activeBuffer.ybase - s3 + 1;
              for (; t3--; ) this._activeBuffer.lines.splice(r2 - 1, 1), this._activeBuffer.lines.splice(i3, 0, this._activeBuffer.getBlankLine(this._eraseAttrData()));
              return this._dirtyRowTracker.markRangeDirty(this._activeBuffer.y, this._activeBuffer.scrollBottom), this._activeBuffer.x = 0, true;
            }
            deleteLines(e3) {
              this._restrictCursor();
              let t3 = e3.params[0] || 1;
              if (this._activeBuffer.y > this._activeBuffer.scrollBottom || this._activeBuffer.y < this._activeBuffer.scrollTop) return true;
              const i3 = this._activeBuffer.ybase + this._activeBuffer.y;
              let s3;
              for (s3 = this._bufferService.rows - 1 - this._activeBuffer.scrollBottom, s3 = this._bufferService.rows - 1 + this._activeBuffer.ybase - s3; t3--; ) this._activeBuffer.lines.splice(i3, 1), this._activeBuffer.lines.splice(s3, 0, this._activeBuffer.getBlankLine(this._eraseAttrData()));
              return this._dirtyRowTracker.markRangeDirty(this._activeBuffer.y, this._activeBuffer.scrollBottom), this._activeBuffer.x = 0, true;
            }
            insertChars(e3) {
              this._restrictCursor();
              const t3 = this._activeBuffer.lines.get(this._activeBuffer.ybase + this._activeBuffer.y);
              return t3 && (t3.insertCells(this._activeBuffer.x, e3.params[0] || 1, this._activeBuffer.getNullCell(this._eraseAttrData())), this._dirtyRowTracker.markDirty(this._activeBuffer.y)), true;
            }
            deleteChars(e3) {
              this._restrictCursor();
              const t3 = this._activeBuffer.lines.get(this._activeBuffer.ybase + this._activeBuffer.y);
              return t3 && (t3.deleteCells(this._activeBuffer.x, e3.params[0] || 1, this._activeBuffer.getNullCell(this._eraseAttrData())), this._dirtyRowTracker.markDirty(this._activeBuffer.y)), true;
            }
            scrollUp(e3) {
              let t3 = e3.params[0] || 1;
              for (; t3--; ) this._activeBuffer.lines.splice(this._activeBuffer.ybase + this._activeBuffer.scrollTop, 1), this._activeBuffer.lines.splice(this._activeBuffer.ybase + this._activeBuffer.scrollBottom, 0, this._activeBuffer.getBlankLine(this._eraseAttrData()));
              return this._dirtyRowTracker.markRangeDirty(this._activeBuffer.scrollTop, this._activeBuffer.scrollBottom), true;
            }
            scrollDown(e3) {
              let t3 = e3.params[0] || 1;
              for (; t3--; ) this._activeBuffer.lines.splice(this._activeBuffer.ybase + this._activeBuffer.scrollBottom, 1), this._activeBuffer.lines.splice(this._activeBuffer.ybase + this._activeBuffer.scrollTop, 0, this._activeBuffer.getBlankLine(l.DEFAULT_ATTR_DATA));
              return this._dirtyRowTracker.markRangeDirty(this._activeBuffer.scrollTop, this._activeBuffer.scrollBottom), true;
            }
            scrollLeft(e3) {
              if (this._activeBuffer.y > this._activeBuffer.scrollBottom || this._activeBuffer.y < this._activeBuffer.scrollTop) return true;
              const t3 = e3.params[0] || 1;
              for (let e4 = this._activeBuffer.scrollTop; e4 <= this._activeBuffer.scrollBottom; ++e4) {
                const i3 = this._activeBuffer.lines.get(this._activeBuffer.ybase + e4);
                i3.deleteCells(0, t3, this._activeBuffer.getNullCell(this._eraseAttrData())), i3.isWrapped = false;
              }
              return this._dirtyRowTracker.markRangeDirty(this._activeBuffer.scrollTop, this._activeBuffer.scrollBottom), true;
            }
            scrollRight(e3) {
              if (this._activeBuffer.y > this._activeBuffer.scrollBottom || this._activeBuffer.y < this._activeBuffer.scrollTop) return true;
              const t3 = e3.params[0] || 1;
              for (let e4 = this._activeBuffer.scrollTop; e4 <= this._activeBuffer.scrollBottom; ++e4) {
                const i3 = this._activeBuffer.lines.get(this._activeBuffer.ybase + e4);
                i3.insertCells(0, t3, this._activeBuffer.getNullCell(this._eraseAttrData())), i3.isWrapped = false;
              }
              return this._dirtyRowTracker.markRangeDirty(this._activeBuffer.scrollTop, this._activeBuffer.scrollBottom), true;
            }
            insertColumns(e3) {
              if (this._activeBuffer.y > this._activeBuffer.scrollBottom || this._activeBuffer.y < this._activeBuffer.scrollTop) return true;
              const t3 = e3.params[0] || 1;
              for (let e4 = this._activeBuffer.scrollTop; e4 <= this._activeBuffer.scrollBottom; ++e4) {
                const i3 = this._activeBuffer.lines.get(this._activeBuffer.ybase + e4);
                i3.insertCells(this._activeBuffer.x, t3, this._activeBuffer.getNullCell(this._eraseAttrData())), i3.isWrapped = false;
              }
              return this._dirtyRowTracker.markRangeDirty(this._activeBuffer.scrollTop, this._activeBuffer.scrollBottom), true;
            }
            deleteColumns(e3) {
              if (this._activeBuffer.y > this._activeBuffer.scrollBottom || this._activeBuffer.y < this._activeBuffer.scrollTop) return true;
              const t3 = e3.params[0] || 1;
              for (let e4 = this._activeBuffer.scrollTop; e4 <= this._activeBuffer.scrollBottom; ++e4) {
                const i3 = this._activeBuffer.lines.get(this._activeBuffer.ybase + e4);
                i3.deleteCells(this._activeBuffer.x, t3, this._activeBuffer.getNullCell(this._eraseAttrData())), i3.isWrapped = false;
              }
              return this._dirtyRowTracker.markRangeDirty(this._activeBuffer.scrollTop, this._activeBuffer.scrollBottom), true;
            }
            eraseChars(e3) {
              this._restrictCursor();
              const t3 = this._activeBuffer.lines.get(this._activeBuffer.ybase + this._activeBuffer.y);
              return t3 && (t3.replaceCells(this._activeBuffer.x, this._activeBuffer.x + (e3.params[0] || 1), this._activeBuffer.getNullCell(this._eraseAttrData())), this._dirtyRowTracker.markDirty(this._activeBuffer.y)), true;
            }
            repeatPrecedingCharacter(e3) {
              const t3 = this._parser.precedingJoinState;
              if (!t3) return true;
              const i3 = e3.params[0] || 1, s3 = p.UnicodeService.extractWidth(t3), r2 = this._activeBuffer.x - s3, n2 = this._activeBuffer.lines.get(this._activeBuffer.ybase + this._activeBuffer.y).getString(r2), o2 = new Uint32Array(n2.length * i3);
              let a2 = 0;
              for (let e4 = 0; e4 < n2.length; ) {
                const t4 = n2.codePointAt(e4) || 0;
                o2[a2++] = t4, e4 += t4 > 65535 ? 2 : 1;
              }
              let h2 = a2;
              for (let e4 = 1; e4 < i3; ++e4) o2.copyWithin(h2, 0, a2), h2 += a2;
              return this.print(o2, 0, h2), true;
            }
            sendDeviceAttributesPrimary(e3) {
              return e3.params[0] > 0 || (this._is("xterm") || this._is("rxvt-unicode") || this._is("screen") ? this._coreService.triggerDataEvent(n.C0.ESC + "[?1;2c") : this._is("linux") && this._coreService.triggerDataEvent(n.C0.ESC + "[?6c")), true;
            }
            sendDeviceAttributesSecondary(e3) {
              return e3.params[0] > 0 || (this._is("xterm") ? this._coreService.triggerDataEvent(n.C0.ESC + "[>0;276;0c") : this._is("rxvt-unicode") ? this._coreService.triggerDataEvent(n.C0.ESC + "[>85;95;0c") : this._is("linux") ? this._coreService.triggerDataEvent(e3.params[0] + "c") : this._is("screen") && this._coreService.triggerDataEvent(n.C0.ESC + "[>83;40003;0c")), true;
            }
            _is(e3) {
              return 0 === (this._optionsService.rawOptions.termName + "").indexOf(e3);
            }
            setMode(e3) {
              for (let t3 = 0; t3 < e3.length; t3++) switch (e3.params[t3]) {
                case 4:
                  this._coreService.modes.insertMode = true;
                  break;
                case 20:
                  this._optionsService.options.convertEol = true;
              }
              return true;
            }
            setModePrivate(e3) {
              for (let t3 = 0; t3 < e3.length; t3++) switch (e3.params[t3]) {
                case 1:
                  this._coreService.decPrivateModes.applicationCursorKeys = true;
                  break;
                case 2:
                  this._charsetService.setgCharset(0, o.DEFAULT_CHARSET), this._charsetService.setgCharset(1, o.DEFAULT_CHARSET), this._charsetService.setgCharset(2, o.DEFAULT_CHARSET), this._charsetService.setgCharset(3, o.DEFAULT_CHARSET);
                  break;
                case 3:
                  this._optionsService.rawOptions.windowOptions.setWinLines && (this._bufferService.resize(132, this._bufferService.rows), this._onRequestReset.fire());
                  break;
                case 6:
                  this._coreService.decPrivateModes.origin = true, this._setCursor(0, 0);
                  break;
                case 7:
                  this._coreService.decPrivateModes.wraparound = true;
                  break;
                case 12:
                  this._optionsService.options.cursorBlink = true;
                  break;
                case 45:
                  this._coreService.decPrivateModes.reverseWraparound = true;
                  break;
                case 66:
                  this._logService.debug("Serial port requested application keypad."), this._coreService.decPrivateModes.applicationKeypad = true, this._onRequestSyncScrollBar.fire();
                  break;
                case 9:
                  this._coreMouseService.activeProtocol = "X10";
                  break;
                case 1e3:
                  this._coreMouseService.activeProtocol = "VT200";
                  break;
                case 1002:
                  this._coreMouseService.activeProtocol = "DRAG";
                  break;
                case 1003:
                  this._coreMouseService.activeProtocol = "ANY";
                  break;
                case 1004:
                  this._coreService.decPrivateModes.sendFocus = true, this._onRequestSendFocus.fire();
                  break;
                case 1005:
                  this._logService.debug("DECSET 1005 not supported (see #2507)");
                  break;
                case 1006:
                  this._coreMouseService.activeEncoding = "SGR";
                  break;
                case 1015:
                  this._logService.debug("DECSET 1015 not supported (see #2507)");
                  break;
                case 1016:
                  this._coreMouseService.activeEncoding = "SGR_PIXELS";
                  break;
                case 25:
                  this._coreService.isCursorHidden = false;
                  break;
                case 1048:
                  this.saveCursor();
                  break;
                case 1049:
                  this.saveCursor();
                case 47:
                case 1047:
                  this._bufferService.buffers.activateAltBuffer(this._eraseAttrData()), this._coreService.isCursorInitialized = true, this._onRequestRefreshRows.fire(0, this._bufferService.rows - 1), this._onRequestSyncScrollBar.fire();
                  break;
                case 2004:
                  this._coreService.decPrivateModes.bracketedPasteMode = true;
              }
              return true;
            }
            resetMode(e3) {
              for (let t3 = 0; t3 < e3.length; t3++) switch (e3.params[t3]) {
                case 4:
                  this._coreService.modes.insertMode = false;
                  break;
                case 20:
                  this._optionsService.options.convertEol = false;
              }
              return true;
            }
            resetModePrivate(e3) {
              for (let t3 = 0; t3 < e3.length; t3++) switch (e3.params[t3]) {
                case 1:
                  this._coreService.decPrivateModes.applicationCursorKeys = false;
                  break;
                case 3:
                  this._optionsService.rawOptions.windowOptions.setWinLines && (this._bufferService.resize(80, this._bufferService.rows), this._onRequestReset.fire());
                  break;
                case 6:
                  this._coreService.decPrivateModes.origin = false, this._setCursor(0, 0);
                  break;
                case 7:
                  this._coreService.decPrivateModes.wraparound = false;
                  break;
                case 12:
                  this._optionsService.options.cursorBlink = false;
                  break;
                case 45:
                  this._coreService.decPrivateModes.reverseWraparound = false;
                  break;
                case 66:
                  this._logService.debug("Switching back to normal keypad."), this._coreService.decPrivateModes.applicationKeypad = false, this._onRequestSyncScrollBar.fire();
                  break;
                case 9:
                case 1e3:
                case 1002:
                case 1003:
                  this._coreMouseService.activeProtocol = "NONE";
                  break;
                case 1004:
                  this._coreService.decPrivateModes.sendFocus = false;
                  break;
                case 1005:
                  this._logService.debug("DECRST 1005 not supported (see #2507)");
                  break;
                case 1006:
                case 1016:
                  this._coreMouseService.activeEncoding = "DEFAULT";
                  break;
                case 1015:
                  this._logService.debug("DECRST 1015 not supported (see #2507)");
                  break;
                case 25:
                  this._coreService.isCursorHidden = true;
                  break;
                case 1048:
                  this.restoreCursor();
                  break;
                case 1049:
                case 47:
                case 1047:
                  this._bufferService.buffers.activateNormalBuffer(), 1049 === e3.params[t3] && this.restoreCursor(), this._coreService.isCursorInitialized = true, this._onRequestRefreshRows.fire(0, this._bufferService.rows - 1), this._onRequestSyncScrollBar.fire();
                  break;
                case 2004:
                  this._coreService.decPrivateModes.bracketedPasteMode = false;
              }
              return true;
            }
            requestMode(e3, t3) {
              const i3 = this._coreService.decPrivateModes, { activeProtocol: s3, activeEncoding: r2 } = this._coreMouseService, o2 = this._coreService, { buffers: a2, cols: h2 } = this._bufferService, { active: c2, alt: l2 } = a2, d2 = this._optionsService.rawOptions, _2 = (e4) => e4 ? 1 : 2, u2 = e3.params[0];
              return f2 = u2, v2 = t3 ? 2 === u2 ? 4 : 4 === u2 ? _2(o2.modes.insertMode) : 12 === u2 ? 3 : 20 === u2 ? _2(d2.convertEol) : 0 : 1 === u2 ? _2(i3.applicationCursorKeys) : 3 === u2 ? d2.windowOptions.setWinLines ? 80 === h2 ? 2 : 132 === h2 ? 1 : 0 : 0 : 6 === u2 ? _2(i3.origin) : 7 === u2 ? _2(i3.wraparound) : 8 === u2 ? 3 : 9 === u2 ? _2("X10" === s3) : 12 === u2 ? _2(d2.cursorBlink) : 25 === u2 ? _2(!o2.isCursorHidden) : 45 === u2 ? _2(i3.reverseWraparound) : 66 === u2 ? _2(i3.applicationKeypad) : 67 === u2 ? 4 : 1e3 === u2 ? _2("VT200" === s3) : 1002 === u2 ? _2("DRAG" === s3) : 1003 === u2 ? _2("ANY" === s3) : 1004 === u2 ? _2(i3.sendFocus) : 1005 === u2 ? 4 : 1006 === u2 ? _2("SGR" === r2) : 1015 === u2 ? 4 : 1016 === u2 ? _2("SGR_PIXELS" === r2) : 1048 === u2 ? 1 : 47 === u2 || 1047 === u2 || 1049 === u2 ? _2(c2 === l2) : 2004 === u2 ? _2(i3.bracketedPasteMode) : 0, o2.triggerDataEvent(`${n.C0.ESC}[${t3 ? "" : "?"}${f2};${v2}$y`), true;
              var f2, v2;
            }
            _updateAttrColor(e3, t3, i3, s3, r2) {
              return 2 === t3 ? (e3 |= 50331648, e3 &= -16777216, e3 |= f.AttributeData.fromColorRGB([i3, s3, r2])) : 5 === t3 && (e3 &= -50331904, e3 |= 33554432 | 255 & i3), e3;
            }
            _extractColor(e3, t3, i3) {
              const s3 = [0, 0, -1, 0, 0, 0];
              let r2 = 0, n2 = 0;
              do {
                if (s3[n2 + r2] = e3.params[t3 + n2], e3.hasSubParams(t3 + n2)) {
                  const i4 = e3.getSubParams(t3 + n2);
                  let o2 = 0;
                  do {
                    5 === s3[1] && (r2 = 1), s3[n2 + o2 + 1 + r2] = i4[o2];
                  } while (++o2 < i4.length && o2 + n2 + 1 + r2 < s3.length);
                  break;
                }
                if (5 === s3[1] && n2 + r2 >= 2 || 2 === s3[1] && n2 + r2 >= 5) break;
                s3[1] && (r2 = 1);
              } while (++n2 + t3 < e3.length && n2 + r2 < s3.length);
              for (let e4 = 2; e4 < s3.length; ++e4) -1 === s3[e4] && (s3[e4] = 0);
              switch (s3[0]) {
                case 38:
                  i3.fg = this._updateAttrColor(i3.fg, s3[1], s3[3], s3[4], s3[5]);
                  break;
                case 48:
                  i3.bg = this._updateAttrColor(i3.bg, s3[1], s3[3], s3[4], s3[5]);
                  break;
                case 58:
                  i3.extended = i3.extended.clone(), i3.extended.underlineColor = this._updateAttrColor(i3.extended.underlineColor, s3[1], s3[3], s3[4], s3[5]);
              }
              return n2;
            }
            _processUnderline(e3, t3) {
              t3.extended = t3.extended.clone(), (!~e3 || e3 > 5) && (e3 = 1), t3.extended.underlineStyle = e3, t3.fg |= 268435456, 0 === e3 && (t3.fg &= -268435457), t3.updateExtended();
            }
            _processSGR0(e3) {
              e3.fg = l.DEFAULT_ATTR_DATA.fg, e3.bg = l.DEFAULT_ATTR_DATA.bg, e3.extended = e3.extended.clone(), e3.extended.underlineStyle = 0, e3.extended.underlineColor &= -67108864, e3.updateExtended();
            }
            charAttributes(e3) {
              if (1 === e3.length && 0 === e3.params[0]) return this._processSGR0(this._curAttrData), true;
              const t3 = e3.length;
              let i3;
              const s3 = this._curAttrData;
              for (let r2 = 0; r2 < t3; r2++) i3 = e3.params[r2], i3 >= 30 && i3 <= 37 ? (s3.fg &= -50331904, s3.fg |= 16777216 | i3 - 30) : i3 >= 40 && i3 <= 47 ? (s3.bg &= -50331904, s3.bg |= 16777216 | i3 - 40) : i3 >= 90 && i3 <= 97 ? (s3.fg &= -50331904, s3.fg |= 16777224 | i3 - 90) : i3 >= 100 && i3 <= 107 ? (s3.bg &= -50331904, s3.bg |= 16777224 | i3 - 100) : 0 === i3 ? this._processSGR0(s3) : 1 === i3 ? s3.fg |= 134217728 : 3 === i3 ? s3.bg |= 67108864 : 4 === i3 ? (s3.fg |= 268435456, this._processUnderline(e3.hasSubParams(r2) ? e3.getSubParams(r2)[0] : 1, s3)) : 5 === i3 ? s3.fg |= 536870912 : 7 === i3 ? s3.fg |= 67108864 : 8 === i3 ? s3.fg |= 1073741824 : 9 === i3 ? s3.fg |= 2147483648 : 2 === i3 ? s3.bg |= 134217728 : 21 === i3 ? this._processUnderline(2, s3) : 22 === i3 ? (s3.fg &= -134217729, s3.bg &= -134217729) : 23 === i3 ? s3.bg &= -67108865 : 24 === i3 ? (s3.fg &= -268435457, this._processUnderline(0, s3)) : 25 === i3 ? s3.fg &= -536870913 : 27 === i3 ? s3.fg &= -67108865 : 28 === i3 ? s3.fg &= -1073741825 : 29 === i3 ? s3.fg &= 2147483647 : 39 === i3 ? (s3.fg &= -67108864, s3.fg |= 16777215 & l.DEFAULT_ATTR_DATA.fg) : 49 === i3 ? (s3.bg &= -67108864, s3.bg |= 16777215 & l.DEFAULT_ATTR_DATA.bg) : 38 === i3 || 48 === i3 || 58 === i3 ? r2 += this._extractColor(e3, r2, s3) : 53 === i3 ? s3.bg |= 1073741824 : 55 === i3 ? s3.bg &= -1073741825 : 59 === i3 ? (s3.extended = s3.extended.clone(), s3.extended.underlineColor = -1, s3.updateExtended()) : 100 === i3 ? (s3.fg &= -67108864, s3.fg |= 16777215 & l.DEFAULT_ATTR_DATA.fg, s3.bg &= -67108864, s3.bg |= 16777215 & l.DEFAULT_ATTR_DATA.bg) : this._logService.debug("Unknown SGR attribute: %d.", i3);
              return true;
            }
            deviceStatus(e3) {
              switch (e3.params[0]) {
                case 5:
                  this._coreService.triggerDataEvent(`${n.C0.ESC}[0n`);
                  break;
                case 6:
                  const e4 = this._activeBuffer.y + 1, t3 = this._activeBuffer.x + 1;
                  this._coreService.triggerDataEvent(`${n.C0.ESC}[${e4};${t3}R`);
              }
              return true;
            }
            deviceStatusPrivate(e3) {
              if (6 === e3.params[0]) {
                const e4 = this._activeBuffer.y + 1, t3 = this._activeBuffer.x + 1;
                this._coreService.triggerDataEvent(`${n.C0.ESC}[?${e4};${t3}R`);
              }
              return true;
            }
            softReset(e3) {
              return this._coreService.isCursorHidden = false, this._onRequestSyncScrollBar.fire(), this._activeBuffer.scrollTop = 0, this._activeBuffer.scrollBottom = this._bufferService.rows - 1, this._curAttrData = l.DEFAULT_ATTR_DATA.clone(), this._coreService.reset(), this._charsetService.reset(), this._activeBuffer.savedX = 0, this._activeBuffer.savedY = this._activeBuffer.ybase, this._activeBuffer.savedCurAttrData.fg = this._curAttrData.fg, this._activeBuffer.savedCurAttrData.bg = this._curAttrData.bg, this._activeBuffer.savedCharset = this._charsetService.charset, this._coreService.decPrivateModes.origin = false, true;
            }
            setCursorStyle(e3) {
              const t3 = e3.params[0] || 1;
              switch (t3) {
                case 1:
                case 2:
                  this._optionsService.options.cursorStyle = "block";
                  break;
                case 3:
                case 4:
                  this._optionsService.options.cursorStyle = "underline";
                  break;
                case 5:
                case 6:
                  this._optionsService.options.cursorStyle = "bar";
              }
              const i3 = t3 % 2 == 1;
              return this._optionsService.options.cursorBlink = i3, true;
            }
            setScrollRegion(e3) {
              const t3 = e3.params[0] || 1;
              let i3;
              return (e3.length < 2 || (i3 = e3.params[1]) > this._bufferService.rows || 0 === i3) && (i3 = this._bufferService.rows), i3 > t3 && (this._activeBuffer.scrollTop = t3 - 1, this._activeBuffer.scrollBottom = i3 - 1, this._setCursor(0, 0)), true;
            }
            windowOptions(e3) {
              if (!w(e3.params[0], this._optionsService.rawOptions.windowOptions)) return true;
              const t3 = e3.length > 1 ? e3.params[1] : 0;
              switch (e3.params[0]) {
                case 14:
                  2 !== t3 && this._onRequestWindowsOptionsReport.fire(y.GET_WIN_SIZE_PIXELS);
                  break;
                case 16:
                  this._onRequestWindowsOptionsReport.fire(y.GET_CELL_SIZE_PIXELS);
                  break;
                case 18:
                  this._bufferService && this._coreService.triggerDataEvent(`${n.C0.ESC}[8;${this._bufferService.rows};${this._bufferService.cols}t`);
                  break;
                case 22:
                  0 !== t3 && 2 !== t3 || (this._windowTitleStack.push(this._windowTitle), this._windowTitleStack.length > 10 && this._windowTitleStack.shift()), 0 !== t3 && 1 !== t3 || (this._iconNameStack.push(this._iconName), this._iconNameStack.length > 10 && this._iconNameStack.shift());
                  break;
                case 23:
                  0 !== t3 && 2 !== t3 || this._windowTitleStack.length && this.setTitle(this._windowTitleStack.pop()), 0 !== t3 && 1 !== t3 || this._iconNameStack.length && this.setIconName(this._iconNameStack.pop());
              }
              return true;
            }
            saveCursor(e3) {
              return this._activeBuffer.savedX = this._activeBuffer.x, this._activeBuffer.savedY = this._activeBuffer.ybase + this._activeBuffer.y, this._activeBuffer.savedCurAttrData.fg = this._curAttrData.fg, this._activeBuffer.savedCurAttrData.bg = this._curAttrData.bg, this._activeBuffer.savedCharset = this._charsetService.charset, true;
            }
            restoreCursor(e3) {
              return this._activeBuffer.x = this._activeBuffer.savedX || 0, this._activeBuffer.y = Math.max(this._activeBuffer.savedY - this._activeBuffer.ybase, 0), this._curAttrData.fg = this._activeBuffer.savedCurAttrData.fg, this._curAttrData.bg = this._activeBuffer.savedCurAttrData.bg, this._charsetService.charset = this._savedCharset, this._activeBuffer.savedCharset && (this._charsetService.charset = this._activeBuffer.savedCharset), this._restrictCursor(), true;
            }
            setTitle(e3) {
              return this._windowTitle = e3, this._onTitleChange.fire(e3), true;
            }
            setIconName(e3) {
              return this._iconName = e3, true;
            }
            setOrReportIndexedColor(e3) {
              const t3 = [], i3 = e3.split(";");
              for (; i3.length > 1; ) {
                const e4 = i3.shift(), s3 = i3.shift();
                if (/^\d+$/.exec(e4)) {
                  const i4 = parseInt(e4);
                  if (D(i4)) if ("?" === s3) t3.push({ type: 0, index: i4 });
                  else {
                    const e5 = (0, S.parseColor)(s3);
                    e5 && t3.push({ type: 1, index: i4, color: e5 });
                  }
                }
              }
              return t3.length && this._onColor.fire(t3), true;
            }
            setHyperlink(e3) {
              const t3 = e3.split(";");
              return !(t3.length < 2) && (t3[1] ? this._createHyperlink(t3[0], t3[1]) : !t3[0] && this._finishHyperlink());
            }
            _createHyperlink(e3, t3) {
              this._getCurrentLinkId() && this._finishHyperlink();
              const i3 = e3.split(":");
              let s3;
              const r2 = i3.findIndex(((e4) => e4.startsWith("id=")));
              return -1 !== r2 && (s3 = i3[r2].slice(3) || void 0), this._curAttrData.extended = this._curAttrData.extended.clone(), this._curAttrData.extended.urlId = this._oscLinkService.registerLink({ id: s3, uri: t3 }), this._curAttrData.updateExtended(), true;
            }
            _finishHyperlink() {
              return this._curAttrData.extended = this._curAttrData.extended.clone(), this._curAttrData.extended.urlId = 0, this._curAttrData.updateExtended(), true;
            }
            _setOrReportSpecialColor(e3, t3) {
              const i3 = e3.split(";");
              for (let e4 = 0; e4 < i3.length && !(t3 >= this._specialColors.length); ++e4, ++t3) if ("?" === i3[e4]) this._onColor.fire([{ type: 0, index: this._specialColors[t3] }]);
              else {
                const s3 = (0, S.parseColor)(i3[e4]);
                s3 && this._onColor.fire([{ type: 1, index: this._specialColors[t3], color: s3 }]);
              }
              return true;
            }
            setOrReportFgColor(e3) {
              return this._setOrReportSpecialColor(e3, 0);
            }
            setOrReportBgColor(e3) {
              return this._setOrReportSpecialColor(e3, 1);
            }
            setOrReportCursorColor(e3) {
              return this._setOrReportSpecialColor(e3, 2);
            }
            restoreIndexedColor(e3) {
              if (!e3) return this._onColor.fire([{ type: 2 }]), true;
              const t3 = [], i3 = e3.split(";");
              for (let e4 = 0; e4 < i3.length; ++e4) if (/^\d+$/.exec(i3[e4])) {
                const s3 = parseInt(i3[e4]);
                D(s3) && t3.push({ type: 2, index: s3 });
              }
              return t3.length && this._onColor.fire(t3), true;
            }
            restoreFgColor(e3) {
              return this._onColor.fire([{ type: 2, index: 256 }]), true;
            }
            restoreBgColor(e3) {
              return this._onColor.fire([{ type: 2, index: 257 }]), true;
            }
            restoreCursorColor(e3) {
              return this._onColor.fire([{ type: 2, index: 258 }]), true;
            }
            nextLine() {
              return this._activeBuffer.x = 0, this.index(), true;
            }
            keypadApplicationMode() {
              return this._logService.debug("Serial port requested application keypad."), this._coreService.decPrivateModes.applicationKeypad = true, this._onRequestSyncScrollBar.fire(), true;
            }
            keypadNumericMode() {
              return this._logService.debug("Switching back to normal keypad."), this._coreService.decPrivateModes.applicationKeypad = false, this._onRequestSyncScrollBar.fire(), true;
            }
            selectDefaultCharset() {
              return this._charsetService.setgLevel(0), this._charsetService.setgCharset(0, o.DEFAULT_CHARSET), true;
            }
            selectCharset(e3) {
              return 2 !== e3.length ? (this.selectDefaultCharset(), true) : ("/" === e3[0] || this._charsetService.setgCharset(C[e3[0]], o.CHARSETS[e3[1]] || o.DEFAULT_CHARSET), true);
            }
            index() {
              return this._restrictCursor(), this._activeBuffer.y++, this._activeBuffer.y === this._activeBuffer.scrollBottom + 1 ? (this._activeBuffer.y--, this._bufferService.scroll(this._eraseAttrData())) : this._activeBuffer.y >= this._bufferService.rows && (this._activeBuffer.y = this._bufferService.rows - 1), this._restrictCursor(), true;
            }
            tabSet() {
              return this._activeBuffer.tabs[this._activeBuffer.x] = true, true;
            }
            reverseIndex() {
              if (this._restrictCursor(), this._activeBuffer.y === this._activeBuffer.scrollTop) {
                const e3 = this._activeBuffer.scrollBottom - this._activeBuffer.scrollTop;
                this._activeBuffer.lines.shiftElements(this._activeBuffer.ybase + this._activeBuffer.y, e3, 1), this._activeBuffer.lines.set(this._activeBuffer.ybase + this._activeBuffer.y, this._activeBuffer.getBlankLine(this._eraseAttrData())), this._dirtyRowTracker.markRangeDirty(this._activeBuffer.scrollTop, this._activeBuffer.scrollBottom);
              } else this._activeBuffer.y--, this._restrictCursor();
              return true;
            }
            fullReset() {
              return this._parser.reset(), this._onRequestReset.fire(), true;
            }
            reset() {
              this._curAttrData = l.DEFAULT_ATTR_DATA.clone(), this._eraseAttrDataInternal = l.DEFAULT_ATTR_DATA.clone();
            }
            _eraseAttrData() {
              return this._eraseAttrDataInternal.bg &= -67108864, this._eraseAttrDataInternal.bg |= 67108863 & this._curAttrData.bg, this._eraseAttrDataInternal;
            }
            setgLevel(e3) {
              return this._charsetService.setgLevel(e3), true;
            }
            screenAlignmentPattern() {
              const e3 = new u.CellData();
              e3.content = 1 << 22 | "E".charCodeAt(0), e3.fg = this._curAttrData.fg, e3.bg = this._curAttrData.bg, this._setCursor(0, 0);
              for (let t3 = 0; t3 < this._bufferService.rows; ++t3) {
                const i3 = this._activeBuffer.ybase + this._activeBuffer.y + t3, s3 = this._activeBuffer.lines.get(i3);
                s3 && (s3.fill(e3), s3.isWrapped = false);
              }
              return this._dirtyRowTracker.markAllDirty(), this._setCursor(0, 0), true;
            }
            requestStatusString(e3, t3) {
              const i3 = this._bufferService.buffer, s3 = this._optionsService.rawOptions;
              return ((e4) => (this._coreService.triggerDataEvent(`${n.C0.ESC}${e4}${n.C0.ESC}\\`), true))('"q' === e3 ? `P1$r${this._curAttrData.isProtected() ? 1 : 0}"q` : '"p' === e3 ? 'P1$r61;1"p' : "r" === e3 ? `P1$r${i3.scrollTop + 1};${i3.scrollBottom + 1}r` : "m" === e3 ? "P1$r0m" : " q" === e3 ? `P1$r${{ block: 2, underline: 4, bar: 6 }[s3.cursorStyle] - (s3.cursorBlink ? 1 : 0)} q` : "P0$r");
            }
            markRangeDirty(e3, t3) {
              this._dirtyRowTracker.markRangeDirty(e3, t3);
            }
          }
          t2.InputHandler = k;
          let L = class {
            constructor(e3) {
              this._bufferService = e3, this.clearRange();
            }
            clearRange() {
              this.start = this._bufferService.buffer.y, this.end = this._bufferService.buffer.y;
            }
            markDirty(e3) {
              e3 < this.start ? this.start = e3 : e3 > this.end && (this.end = e3);
            }
            markRangeDirty(e3, t3) {
              e3 > t3 && (E = e3, e3 = t3, t3 = E), e3 < this.start && (this.start = e3), t3 > this.end && (this.end = t3);
            }
            markAllDirty() {
              this.markRangeDirty(0, this._bufferService.rows - 1);
            }
          };
          function D(e3) {
            return 0 <= e3 && e3 < 256;
          }
          L = s2([r(0, v.IBufferService)], L);
        }, 844: (e2, t2) => {
          function i2(e3) {
            for (const t3 of e3) t3.dispose();
            e3.length = 0;
          }
          Object.defineProperty(t2, "__esModule", { value: true }), t2.getDisposeArrayDisposable = t2.disposeArray = t2.toDisposable = t2.MutableDisposable = t2.Disposable = void 0, t2.Disposable = class {
            constructor() {
              this._disposables = [], this._isDisposed = false;
            }
            dispose() {
              this._isDisposed = true;
              for (const e3 of this._disposables) e3.dispose();
              this._disposables.length = 0;
            }
            register(e3) {
              return this._disposables.push(e3), e3;
            }
            unregister(e3) {
              const t3 = this._disposables.indexOf(e3);
              -1 !== t3 && this._disposables.splice(t3, 1);
            }
          }, t2.MutableDisposable = class {
            constructor() {
              this._isDisposed = false;
            }
            get value() {
              return this._isDisposed ? void 0 : this._value;
            }
            set value(e3) {
              this._isDisposed || e3 === this._value || (this._value?.dispose(), this._value = e3);
            }
            clear() {
              this.value = void 0;
            }
            dispose() {
              this._isDisposed = true, this._value?.dispose(), this._value = void 0;
            }
          }, t2.toDisposable = function(e3) {
            return { dispose: e3 };
          }, t2.disposeArray = i2, t2.getDisposeArrayDisposable = function(e3) {
            return { dispose: () => i2(e3) };
          };
        }, 1505: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.FourKeyMap = t2.TwoKeyMap = void 0;
          class i2 {
            constructor() {
              this._data = {};
            }
            set(e3, t3, i3) {
              this._data[e3] || (this._data[e3] = {}), this._data[e3][t3] = i3;
            }
            get(e3, t3) {
              return this._data[e3] ? this._data[e3][t3] : void 0;
            }
            clear() {
              this._data = {};
            }
          }
          t2.TwoKeyMap = i2, t2.FourKeyMap = class {
            constructor() {
              this._data = new i2();
            }
            set(e3, t3, s2, r, n) {
              this._data.get(e3, t3) || this._data.set(e3, t3, new i2()), this._data.get(e3, t3).set(s2, r, n);
            }
            get(e3, t3, i3, s2) {
              return this._data.get(e3, t3)?.get(i3, s2);
            }
            clear() {
              this._data.clear();
            }
          };
        }, 6114: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.isChromeOS = t2.isLinux = t2.isWindows = t2.isIphone = t2.isIpad = t2.isMac = t2.getSafariVersion = t2.isSafari = t2.isLegacyEdge = t2.isFirefox = t2.isNode = void 0, t2.isNode = "undefined" != typeof process && "title" in process;
          const i2 = t2.isNode ? "node" : navigator.userAgent, s2 = t2.isNode ? "node" : navigator.platform;
          t2.isFirefox = i2.includes("Firefox"), t2.isLegacyEdge = i2.includes("Edge"), t2.isSafari = /^((?!chrome|android).)*safari/i.test(i2), t2.getSafariVersion = function() {
            if (!t2.isSafari) return 0;
            const e3 = i2.match(/Version\/(\d+)/);
            return null === e3 || e3.length < 2 ? 0 : parseInt(e3[1]);
          }, t2.isMac = ["Macintosh", "MacIntel", "MacPPC", "Mac68K"].includes(s2), t2.isIpad = "iPad" === s2, t2.isIphone = "iPhone" === s2, t2.isWindows = ["Windows", "Win16", "Win32", "WinCE"].includes(s2), t2.isLinux = s2.indexOf("Linux") >= 0, t2.isChromeOS = /\bCrOS\b/.test(i2);
        }, 6106: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.SortedList = void 0;
          let i2 = 0;
          t2.SortedList = class {
            constructor(e3) {
              this._getKey = e3, this._array = [];
            }
            clear() {
              this._array.length = 0;
            }
            insert(e3) {
              0 !== this._array.length ? (i2 = this._search(this._getKey(e3)), this._array.splice(i2, 0, e3)) : this._array.push(e3);
            }
            delete(e3) {
              if (0 === this._array.length) return false;
              const t3 = this._getKey(e3);
              if (void 0 === t3) return false;
              if (i2 = this._search(t3), -1 === i2) return false;
              if (this._getKey(this._array[i2]) !== t3) return false;
              do {
                if (this._array[i2] === e3) return this._array.splice(i2, 1), true;
              } while (++i2 < this._array.length && this._getKey(this._array[i2]) === t3);
              return false;
            }
            *getKeyIterator(e3) {
              if (0 !== this._array.length && (i2 = this._search(e3), !(i2 < 0 || i2 >= this._array.length) && this._getKey(this._array[i2]) === e3)) do {
                yield this._array[i2];
              } while (++i2 < this._array.length && this._getKey(this._array[i2]) === e3);
            }
            forEachByKey(e3, t3) {
              if (0 !== this._array.length && (i2 = this._search(e3), !(i2 < 0 || i2 >= this._array.length) && this._getKey(this._array[i2]) === e3)) do {
                t3(this._array[i2]);
              } while (++i2 < this._array.length && this._getKey(this._array[i2]) === e3);
            }
            values() {
              return [...this._array].values();
            }
            _search(e3) {
              let t3 = 0, i3 = this._array.length - 1;
              for (; i3 >= t3; ) {
                let s2 = t3 + i3 >> 1;
                const r = this._getKey(this._array[s2]);
                if (r > e3) i3 = s2 - 1;
                else {
                  if (!(r < e3)) {
                    for (; s2 > 0 && this._getKey(this._array[s2 - 1]) === e3; ) s2--;
                    return s2;
                  }
                  t3 = s2 + 1;
                }
              }
              return t3;
            }
          };
        }, 7226: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.DebouncedIdleTask = t2.IdleTaskQueue = t2.PriorityTaskQueue = void 0;
          const s2 = i2(6114);
          class r {
            constructor() {
              this._tasks = [], this._i = 0;
            }
            enqueue(e3) {
              this._tasks.push(e3), this._start();
            }
            flush() {
              for (; this._i < this._tasks.length; ) this._tasks[this._i]() || this._i++;
              this.clear();
            }
            clear() {
              this._idleCallback && (this._cancelCallback(this._idleCallback), this._idleCallback = void 0), this._i = 0, this._tasks.length = 0;
            }
            _start() {
              this._idleCallback || (this._idleCallback = this._requestCallback(this._process.bind(this)));
            }
            _process(e3) {
              this._idleCallback = void 0;
              let t3 = 0, i3 = 0, s3 = e3.timeRemaining(), r2 = 0;
              for (; this._i < this._tasks.length; ) {
                if (t3 = Date.now(), this._tasks[this._i]() || this._i++, t3 = Math.max(1, Date.now() - t3), i3 = Math.max(t3, i3), r2 = e3.timeRemaining(), 1.5 * i3 > r2) return s3 - t3 < -20 && console.warn(`task queue exceeded allotted deadline by ${Math.abs(Math.round(s3 - t3))}ms`), void this._start();
                s3 = r2;
              }
              this.clear();
            }
          }
          class n extends r {
            _requestCallback(e3) {
              return setTimeout((() => e3(this._createDeadline(16))));
            }
            _cancelCallback(e3) {
              clearTimeout(e3);
            }
            _createDeadline(e3) {
              const t3 = Date.now() + e3;
              return { timeRemaining: () => Math.max(0, t3 - Date.now()) };
            }
          }
          t2.PriorityTaskQueue = n, t2.IdleTaskQueue = !s2.isNode && "requestIdleCallback" in window ? class extends r {
            _requestCallback(e3) {
              return requestIdleCallback(e3);
            }
            _cancelCallback(e3) {
              cancelIdleCallback(e3);
            }
          } : n, t2.DebouncedIdleTask = class {
            constructor() {
              this._queue = new t2.IdleTaskQueue();
            }
            set(e3) {
              this._queue.clear(), this._queue.enqueue(e3);
            }
            flush() {
              this._queue.flush();
            }
          };
        }, 9282: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.updateWindowsModeWrappedState = void 0;
          const s2 = i2(643);
          t2.updateWindowsModeWrappedState = function(e3) {
            const t3 = e3.buffer.lines.get(e3.buffer.ybase + e3.buffer.y - 1), i3 = t3?.get(e3.cols - 1), r = e3.buffer.lines.get(e3.buffer.ybase + e3.buffer.y);
            r && i3 && (r.isWrapped = i3[s2.CHAR_DATA_CODE_INDEX] !== s2.NULL_CELL_CODE && i3[s2.CHAR_DATA_CODE_INDEX] !== s2.WHITESPACE_CELL_CODE);
          };
        }, 3734: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.ExtendedAttrs = t2.AttributeData = void 0;
          class i2 {
            constructor() {
              this.fg = 0, this.bg = 0, this.extended = new s2();
            }
            static toColorRGB(e3) {
              return [e3 >>> 16 & 255, e3 >>> 8 & 255, 255 & e3];
            }
            static fromColorRGB(e3) {
              return (255 & e3[0]) << 16 | (255 & e3[1]) << 8 | 255 & e3[2];
            }
            clone() {
              const e3 = new i2();
              return e3.fg = this.fg, e3.bg = this.bg, e3.extended = this.extended.clone(), e3;
            }
            isInverse() {
              return 67108864 & this.fg;
            }
            isBold() {
              return 134217728 & this.fg;
            }
            isUnderline() {
              return this.hasExtendedAttrs() && 0 !== this.extended.underlineStyle ? 1 : 268435456 & this.fg;
            }
            isBlink() {
              return 536870912 & this.fg;
            }
            isInvisible() {
              return 1073741824 & this.fg;
            }
            isItalic() {
              return 67108864 & this.bg;
            }
            isDim() {
              return 134217728 & this.bg;
            }
            isStrikethrough() {
              return 2147483648 & this.fg;
            }
            isProtected() {
              return 536870912 & this.bg;
            }
            isOverline() {
              return 1073741824 & this.bg;
            }
            getFgColorMode() {
              return 50331648 & this.fg;
            }
            getBgColorMode() {
              return 50331648 & this.bg;
            }
            isFgRGB() {
              return 50331648 == (50331648 & this.fg);
            }
            isBgRGB() {
              return 50331648 == (50331648 & this.bg);
            }
            isFgPalette() {
              return 16777216 == (50331648 & this.fg) || 33554432 == (50331648 & this.fg);
            }
            isBgPalette() {
              return 16777216 == (50331648 & this.bg) || 33554432 == (50331648 & this.bg);
            }
            isFgDefault() {
              return 0 == (50331648 & this.fg);
            }
            isBgDefault() {
              return 0 == (50331648 & this.bg);
            }
            isAttributeDefault() {
              return 0 === this.fg && 0 === this.bg;
            }
            getFgColor() {
              switch (50331648 & this.fg) {
                case 16777216:
                case 33554432:
                  return 255 & this.fg;
                case 50331648:
                  return 16777215 & this.fg;
                default:
                  return -1;
              }
            }
            getBgColor() {
              switch (50331648 & this.bg) {
                case 16777216:
                case 33554432:
                  return 255 & this.bg;
                case 50331648:
                  return 16777215 & this.bg;
                default:
                  return -1;
              }
            }
            hasExtendedAttrs() {
              return 268435456 & this.bg;
            }
            updateExtended() {
              this.extended.isEmpty() ? this.bg &= -268435457 : this.bg |= 268435456;
            }
            getUnderlineColor() {
              if (268435456 & this.bg && ~this.extended.underlineColor) switch (50331648 & this.extended.underlineColor) {
                case 16777216:
                case 33554432:
                  return 255 & this.extended.underlineColor;
                case 50331648:
                  return 16777215 & this.extended.underlineColor;
                default:
                  return this.getFgColor();
              }
              return this.getFgColor();
            }
            getUnderlineColorMode() {
              return 268435456 & this.bg && ~this.extended.underlineColor ? 50331648 & this.extended.underlineColor : this.getFgColorMode();
            }
            isUnderlineColorRGB() {
              return 268435456 & this.bg && ~this.extended.underlineColor ? 50331648 == (50331648 & this.extended.underlineColor) : this.isFgRGB();
            }
            isUnderlineColorPalette() {
              return 268435456 & this.bg && ~this.extended.underlineColor ? 16777216 == (50331648 & this.extended.underlineColor) || 33554432 == (50331648 & this.extended.underlineColor) : this.isFgPalette();
            }
            isUnderlineColorDefault() {
              return 268435456 & this.bg && ~this.extended.underlineColor ? 0 == (50331648 & this.extended.underlineColor) : this.isFgDefault();
            }
            getUnderlineStyle() {
              return 268435456 & this.fg ? 268435456 & this.bg ? this.extended.underlineStyle : 1 : 0;
            }
            getUnderlineVariantOffset() {
              return this.extended.underlineVariantOffset;
            }
          }
          t2.AttributeData = i2;
          class s2 {
            get ext() {
              return this._urlId ? -469762049 & this._ext | this.underlineStyle << 26 : this._ext;
            }
            set ext(e3) {
              this._ext = e3;
            }
            get underlineStyle() {
              return this._urlId ? 5 : (469762048 & this._ext) >> 26;
            }
            set underlineStyle(e3) {
              this._ext &= -469762049, this._ext |= e3 << 26 & 469762048;
            }
            get underlineColor() {
              return 67108863 & this._ext;
            }
            set underlineColor(e3) {
              this._ext &= -67108864, this._ext |= 67108863 & e3;
            }
            get urlId() {
              return this._urlId;
            }
            set urlId(e3) {
              this._urlId = e3;
            }
            get underlineVariantOffset() {
              const e3 = (3758096384 & this._ext) >> 29;
              return e3 < 0 ? 4294967288 ^ e3 : e3;
            }
            set underlineVariantOffset(e3) {
              this._ext &= 536870911, this._ext |= e3 << 29 & 3758096384;
            }
            constructor(e3 = 0, t3 = 0) {
              this._ext = 0, this._urlId = 0, this._ext = e3, this._urlId = t3;
            }
            clone() {
              return new s2(this._ext, this._urlId);
            }
            isEmpty() {
              return 0 === this.underlineStyle && 0 === this._urlId;
            }
          }
          t2.ExtendedAttrs = s2;
        }, 9092: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.Buffer = t2.MAX_BUFFER_SIZE = void 0;
          const s2 = i2(6349), r = i2(7226), n = i2(3734), o = i2(8437), a = i2(4634), h = i2(511), c = i2(643), l = i2(4863), d = i2(7116);
          t2.MAX_BUFFER_SIZE = 4294967295, t2.Buffer = class {
            constructor(e3, t3, i3) {
              this._hasScrollback = e3, this._optionsService = t3, this._bufferService = i3, this.ydisp = 0, this.ybase = 0, this.y = 0, this.x = 0, this.tabs = {}, this.savedY = 0, this.savedX = 0, this.savedCurAttrData = o.DEFAULT_ATTR_DATA.clone(), this.savedCharset = d.DEFAULT_CHARSET, this.markers = [], this._nullCell = h.CellData.fromCharData([0, c.NULL_CELL_CHAR, c.NULL_CELL_WIDTH, c.NULL_CELL_CODE]), this._whitespaceCell = h.CellData.fromCharData([0, c.WHITESPACE_CELL_CHAR, c.WHITESPACE_CELL_WIDTH, c.WHITESPACE_CELL_CODE]), this._isClearing = false, this._memoryCleanupQueue = new r.IdleTaskQueue(), this._memoryCleanupPosition = 0, this._cols = this._bufferService.cols, this._rows = this._bufferService.rows, this.lines = new s2.CircularList(this._getCorrectBufferLength(this._rows)), this.scrollTop = 0, this.scrollBottom = this._rows - 1, this.setupTabStops();
            }
            getNullCell(e3) {
              return e3 ? (this._nullCell.fg = e3.fg, this._nullCell.bg = e3.bg, this._nullCell.extended = e3.extended) : (this._nullCell.fg = 0, this._nullCell.bg = 0, this._nullCell.extended = new n.ExtendedAttrs()), this._nullCell;
            }
            getWhitespaceCell(e3) {
              return e3 ? (this._whitespaceCell.fg = e3.fg, this._whitespaceCell.bg = e3.bg, this._whitespaceCell.extended = e3.extended) : (this._whitespaceCell.fg = 0, this._whitespaceCell.bg = 0, this._whitespaceCell.extended = new n.ExtendedAttrs()), this._whitespaceCell;
            }
            getBlankLine(e3, t3) {
              return new o.BufferLine(this._bufferService.cols, this.getNullCell(e3), t3);
            }
            get hasScrollback() {
              return this._hasScrollback && this.lines.maxLength > this._rows;
            }
            get isCursorInViewport() {
              const e3 = this.ybase + this.y - this.ydisp;
              return e3 >= 0 && e3 < this._rows;
            }
            _getCorrectBufferLength(e3) {
              if (!this._hasScrollback) return e3;
              const i3 = e3 + this._optionsService.rawOptions.scrollback;
              return i3 > t2.MAX_BUFFER_SIZE ? t2.MAX_BUFFER_SIZE : i3;
            }
            fillViewportRows(e3) {
              if (0 === this.lines.length) {
                void 0 === e3 && (e3 = o.DEFAULT_ATTR_DATA);
                let t3 = this._rows;
                for (; t3--; ) this.lines.push(this.getBlankLine(e3));
              }
            }
            clear() {
              this.ydisp = 0, this.ybase = 0, this.y = 0, this.x = 0, this.lines = new s2.CircularList(this._getCorrectBufferLength(this._rows)), this.scrollTop = 0, this.scrollBottom = this._rows - 1, this.setupTabStops();
            }
            resize(e3, t3) {
              const i3 = this.getNullCell(o.DEFAULT_ATTR_DATA);
              let s3 = 0;
              const r2 = this._getCorrectBufferLength(t3);
              if (r2 > this.lines.maxLength && (this.lines.maxLength = r2), this.lines.length > 0) {
                if (this._cols < e3) for (let t4 = 0; t4 < this.lines.length; t4++) s3 += +this.lines.get(t4).resize(e3, i3);
                let n2 = 0;
                if (this._rows < t3) for (let s4 = this._rows; s4 < t3; s4++) this.lines.length < t3 + this.ybase && (this._optionsService.rawOptions.windowsMode || void 0 !== this._optionsService.rawOptions.windowsPty.backend || void 0 !== this._optionsService.rawOptions.windowsPty.buildNumber ? this.lines.push(new o.BufferLine(e3, i3)) : this.ybase > 0 && this.lines.length <= this.ybase + this.y + n2 + 1 ? (this.ybase--, n2++, this.ydisp > 0 && this.ydisp--) : this.lines.push(new o.BufferLine(e3, i3)));
                else for (let e4 = this._rows; e4 > t3; e4--) this.lines.length > t3 + this.ybase && (this.lines.length > this.ybase + this.y + 1 ? this.lines.pop() : (this.ybase++, this.ydisp++));
                if (r2 < this.lines.maxLength) {
                  const e4 = this.lines.length - r2;
                  e4 > 0 && (this.lines.trimStart(e4), this.ybase = Math.max(this.ybase - e4, 0), this.ydisp = Math.max(this.ydisp - e4, 0), this.savedY = Math.max(this.savedY - e4, 0)), this.lines.maxLength = r2;
                }
                this.x = Math.min(this.x, e3 - 1), this.y = Math.min(this.y, t3 - 1), n2 && (this.y += n2), this.savedX = Math.min(this.savedX, e3 - 1), this.scrollTop = 0;
              }
              if (this.scrollBottom = t3 - 1, this._isReflowEnabled && (this._reflow(e3, t3), this._cols > e3)) for (let t4 = 0; t4 < this.lines.length; t4++) s3 += +this.lines.get(t4).resize(e3, i3);
              this._cols = e3, this._rows = t3, this._memoryCleanupQueue.clear(), s3 > 0.1 * this.lines.length && (this._memoryCleanupPosition = 0, this._memoryCleanupQueue.enqueue((() => this._batchedMemoryCleanup())));
            }
            _batchedMemoryCleanup() {
              let e3 = true;
              this._memoryCleanupPosition >= this.lines.length && (this._memoryCleanupPosition = 0, e3 = false);
              let t3 = 0;
              for (; this._memoryCleanupPosition < this.lines.length; ) if (t3 += this.lines.get(this._memoryCleanupPosition++).cleanupMemory(), t3 > 100) return true;
              return e3;
            }
            get _isReflowEnabled() {
              const e3 = this._optionsService.rawOptions.windowsPty;
              return e3 && e3.buildNumber ? this._hasScrollback && "conpty" === e3.backend && e3.buildNumber >= 21376 : this._hasScrollback && !this._optionsService.rawOptions.windowsMode;
            }
            _reflow(e3, t3) {
              this._cols !== e3 && (e3 > this._cols ? this._reflowLarger(e3, t3) : this._reflowSmaller(e3, t3));
            }
            _reflowLarger(e3, t3) {
              const i3 = (0, a.reflowLargerGetLinesToRemove)(this.lines, this._cols, e3, this.ybase + this.y, this.getNullCell(o.DEFAULT_ATTR_DATA));
              if (i3.length > 0) {
                const s3 = (0, a.reflowLargerCreateNewLayout)(this.lines, i3);
                (0, a.reflowLargerApplyNewLayout)(this.lines, s3.layout), this._reflowLargerAdjustViewport(e3, t3, s3.countRemoved);
              }
            }
            _reflowLargerAdjustViewport(e3, t3, i3) {
              const s3 = this.getNullCell(o.DEFAULT_ATTR_DATA);
              let r2 = i3;
              for (; r2-- > 0; ) 0 === this.ybase ? (this.y > 0 && this.y--, this.lines.length < t3 && this.lines.push(new o.BufferLine(e3, s3))) : (this.ydisp === this.ybase && this.ydisp--, this.ybase--);
              this.savedY = Math.max(this.savedY - i3, 0);
            }
            _reflowSmaller(e3, t3) {
              const i3 = this.getNullCell(o.DEFAULT_ATTR_DATA), s3 = [];
              let r2 = 0;
              for (let n2 = this.lines.length - 1; n2 >= 0; n2--) {
                let h2 = this.lines.get(n2);
                if (!h2 || !h2.isWrapped && h2.getTrimmedLength() <= e3) continue;
                const c2 = [h2];
                for (; h2.isWrapped && n2 > 0; ) h2 = this.lines.get(--n2), c2.unshift(h2);
                const l2 = this.ybase + this.y;
                if (l2 >= n2 && l2 < n2 + c2.length) continue;
                const d2 = c2[c2.length - 1].getTrimmedLength(), _ = (0, a.reflowSmallerGetNewLineLengths)(c2, this._cols, e3), u = _.length - c2.length;
                let f;
                f = 0 === this.ybase && this.y !== this.lines.length - 1 ? Math.max(0, this.y - this.lines.maxLength + u) : Math.max(0, this.lines.length - this.lines.maxLength + u);
                const v = [];
                for (let e4 = 0; e4 < u; e4++) {
                  const e5 = this.getBlankLine(o.DEFAULT_ATTR_DATA, true);
                  v.push(e5);
                }
                v.length > 0 && (s3.push({ start: n2 + c2.length + r2, newLines: v }), r2 += v.length), c2.push(...v);
                let p = _.length - 1, g = _[p];
                0 === g && (p--, g = _[p]);
                let m = c2.length - u - 1, S = d2;
                for (; m >= 0; ) {
                  const e4 = Math.min(S, g);
                  if (void 0 === c2[p]) break;
                  if (c2[p].copyCellsFrom(c2[m], S - e4, g - e4, e4, true), g -= e4, 0 === g && (p--, g = _[p]), S -= e4, 0 === S) {
                    m--;
                    const e5 = Math.max(m, 0);
                    S = (0, a.getWrappedLineTrimmedLength)(c2, e5, this._cols);
                  }
                }
                for (let t4 = 0; t4 < c2.length; t4++) _[t4] < e3 && c2[t4].setCell(_[t4], i3);
                let C = u - f;
                for (; C-- > 0; ) 0 === this.ybase ? this.y < t3 - 1 ? (this.y++, this.lines.pop()) : (this.ybase++, this.ydisp++) : this.ybase < Math.min(this.lines.maxLength, this.lines.length + r2) - t3 && (this.ybase === this.ydisp && this.ydisp++, this.ybase++);
                this.savedY = Math.min(this.savedY + u, this.ybase + t3 - 1);
              }
              if (s3.length > 0) {
                const e4 = [], t4 = [];
                for (let e5 = 0; e5 < this.lines.length; e5++) t4.push(this.lines.get(e5));
                const i4 = this.lines.length;
                let n2 = i4 - 1, o2 = 0, a2 = s3[o2];
                this.lines.length = Math.min(this.lines.maxLength, this.lines.length + r2);
                let h2 = 0;
                for (let c3 = Math.min(this.lines.maxLength - 1, i4 + r2 - 1); c3 >= 0; c3--) if (a2 && a2.start > n2 + h2) {
                  for (let e5 = a2.newLines.length - 1; e5 >= 0; e5--) this.lines.set(c3--, a2.newLines[e5]);
                  c3++, e4.push({ index: n2 + 1, amount: a2.newLines.length }), h2 += a2.newLines.length, a2 = s3[++o2];
                } else this.lines.set(c3, t4[n2--]);
                let c2 = 0;
                for (let t5 = e4.length - 1; t5 >= 0; t5--) e4[t5].index += c2, this.lines.onInsertEmitter.fire(e4[t5]), c2 += e4[t5].amount;
                const l2 = Math.max(0, i4 + r2 - this.lines.maxLength);
                l2 > 0 && this.lines.onTrimEmitter.fire(l2);
              }
            }
            translateBufferLineToString(e3, t3, i3 = 0, s3) {
              const r2 = this.lines.get(e3);
              return r2 ? r2.translateToString(t3, i3, s3) : "";
            }
            getWrappedRangeForLine(e3) {
              let t3 = e3, i3 = e3;
              for (; t3 > 0 && this.lines.get(t3).isWrapped; ) t3--;
              for (; i3 + 1 < this.lines.length && this.lines.get(i3 + 1).isWrapped; ) i3++;
              return { first: t3, last: i3 };
            }
            setupTabStops(e3) {
              for (null != e3 ? this.tabs[e3] || (e3 = this.prevStop(e3)) : (this.tabs = {}, e3 = 0); e3 < this._cols; e3 += this._optionsService.rawOptions.tabStopWidth) this.tabs[e3] = true;
            }
            prevStop(e3) {
              for (null == e3 && (e3 = this.x); !this.tabs[--e3] && e3 > 0; ) ;
              return e3 >= this._cols ? this._cols - 1 : e3 < 0 ? 0 : e3;
            }
            nextStop(e3) {
              for (null == e3 && (e3 = this.x); !this.tabs[++e3] && e3 < this._cols; ) ;
              return e3 >= this._cols ? this._cols - 1 : e3 < 0 ? 0 : e3;
            }
            clearMarkers(e3) {
              this._isClearing = true;
              for (let t3 = 0; t3 < this.markers.length; t3++) this.markers[t3].line === e3 && (this.markers[t3].dispose(), this.markers.splice(t3--, 1));
              this._isClearing = false;
            }
            clearAllMarkers() {
              this._isClearing = true;
              for (let e3 = 0; e3 < this.markers.length; e3++) this.markers[e3].dispose(), this.markers.splice(e3--, 1);
              this._isClearing = false;
            }
            addMarker(e3) {
              const t3 = new l.Marker(e3);
              return this.markers.push(t3), t3.register(this.lines.onTrim(((e4) => {
                t3.line -= e4, t3.line < 0 && t3.dispose();
              }))), t3.register(this.lines.onInsert(((e4) => {
                t3.line >= e4.index && (t3.line += e4.amount);
              }))), t3.register(this.lines.onDelete(((e4) => {
                t3.line >= e4.index && t3.line < e4.index + e4.amount && t3.dispose(), t3.line > e4.index && (t3.line -= e4.amount);
              }))), t3.register(t3.onDispose((() => this._removeMarker(t3)))), t3;
            }
            _removeMarker(e3) {
              this._isClearing || this.markers.splice(this.markers.indexOf(e3), 1);
            }
          };
        }, 8437: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.BufferLine = t2.DEFAULT_ATTR_DATA = void 0;
          const s2 = i2(3734), r = i2(511), n = i2(643), o = i2(482);
          t2.DEFAULT_ATTR_DATA = Object.freeze(new s2.AttributeData());
          let a = 0;
          class h {
            constructor(e3, t3, i3 = false) {
              this.isWrapped = i3, this._combined = {}, this._extendedAttrs = {}, this._data = new Uint32Array(3 * e3);
              const s3 = t3 || r.CellData.fromCharData([0, n.NULL_CELL_CHAR, n.NULL_CELL_WIDTH, n.NULL_CELL_CODE]);
              for (let t4 = 0; t4 < e3; ++t4) this.setCell(t4, s3);
              this.length = e3;
            }
            get(e3) {
              const t3 = this._data[3 * e3 + 0], i3 = 2097151 & t3;
              return [this._data[3 * e3 + 1], 2097152 & t3 ? this._combined[e3] : i3 ? (0, o.stringFromCodePoint)(i3) : "", t3 >> 22, 2097152 & t3 ? this._combined[e3].charCodeAt(this._combined[e3].length - 1) : i3];
            }
            set(e3, t3) {
              this._data[3 * e3 + 1] = t3[n.CHAR_DATA_ATTR_INDEX], t3[n.CHAR_DATA_CHAR_INDEX].length > 1 ? (this._combined[e3] = t3[1], this._data[3 * e3 + 0] = 2097152 | e3 | t3[n.CHAR_DATA_WIDTH_INDEX] << 22) : this._data[3 * e3 + 0] = t3[n.CHAR_DATA_CHAR_INDEX].charCodeAt(0) | t3[n.CHAR_DATA_WIDTH_INDEX] << 22;
            }
            getWidth(e3) {
              return this._data[3 * e3 + 0] >> 22;
            }
            hasWidth(e3) {
              return 12582912 & this._data[3 * e3 + 0];
            }
            getFg(e3) {
              return this._data[3 * e3 + 1];
            }
            getBg(e3) {
              return this._data[3 * e3 + 2];
            }
            hasContent(e3) {
              return 4194303 & this._data[3 * e3 + 0];
            }
            getCodePoint(e3) {
              const t3 = this._data[3 * e3 + 0];
              return 2097152 & t3 ? this._combined[e3].charCodeAt(this._combined[e3].length - 1) : 2097151 & t3;
            }
            isCombined(e3) {
              return 2097152 & this._data[3 * e3 + 0];
            }
            getString(e3) {
              const t3 = this._data[3 * e3 + 0];
              return 2097152 & t3 ? this._combined[e3] : 2097151 & t3 ? (0, o.stringFromCodePoint)(2097151 & t3) : "";
            }
            isProtected(e3) {
              return 536870912 & this._data[3 * e3 + 2];
            }
            loadCell(e3, t3) {
              return a = 3 * e3, t3.content = this._data[a + 0], t3.fg = this._data[a + 1], t3.bg = this._data[a + 2], 2097152 & t3.content && (t3.combinedData = this._combined[e3]), 268435456 & t3.bg && (t3.extended = this._extendedAttrs[e3]), t3;
            }
            setCell(e3, t3) {
              2097152 & t3.content && (this._combined[e3] = t3.combinedData), 268435456 & t3.bg && (this._extendedAttrs[e3] = t3.extended), this._data[3 * e3 + 0] = t3.content, this._data[3 * e3 + 1] = t3.fg, this._data[3 * e3 + 2] = t3.bg;
            }
            setCellFromCodepoint(e3, t3, i3, s3) {
              268435456 & s3.bg && (this._extendedAttrs[e3] = s3.extended), this._data[3 * e3 + 0] = t3 | i3 << 22, this._data[3 * e3 + 1] = s3.fg, this._data[3 * e3 + 2] = s3.bg;
            }
            addCodepointToCell(e3, t3, i3) {
              let s3 = this._data[3 * e3 + 0];
              2097152 & s3 ? this._combined[e3] += (0, o.stringFromCodePoint)(t3) : 2097151 & s3 ? (this._combined[e3] = (0, o.stringFromCodePoint)(2097151 & s3) + (0, o.stringFromCodePoint)(t3), s3 &= -2097152, s3 |= 2097152) : s3 = t3 | 1 << 22, i3 && (s3 &= -12582913, s3 |= i3 << 22), this._data[3 * e3 + 0] = s3;
            }
            insertCells(e3, t3, i3) {
              if ((e3 %= this.length) && 2 === this.getWidth(e3 - 1) && this.setCellFromCodepoint(e3 - 1, 0, 1, i3), t3 < this.length - e3) {
                const s3 = new r.CellData();
                for (let i4 = this.length - e3 - t3 - 1; i4 >= 0; --i4) this.setCell(e3 + t3 + i4, this.loadCell(e3 + i4, s3));
                for (let s4 = 0; s4 < t3; ++s4) this.setCell(e3 + s4, i3);
              } else for (let t4 = e3; t4 < this.length; ++t4) this.setCell(t4, i3);
              2 === this.getWidth(this.length - 1) && this.setCellFromCodepoint(this.length - 1, 0, 1, i3);
            }
            deleteCells(e3, t3, i3) {
              if (e3 %= this.length, t3 < this.length - e3) {
                const s3 = new r.CellData();
                for (let i4 = 0; i4 < this.length - e3 - t3; ++i4) this.setCell(e3 + i4, this.loadCell(e3 + t3 + i4, s3));
                for (let e4 = this.length - t3; e4 < this.length; ++e4) this.setCell(e4, i3);
              } else for (let t4 = e3; t4 < this.length; ++t4) this.setCell(t4, i3);
              e3 && 2 === this.getWidth(e3 - 1) && this.setCellFromCodepoint(e3 - 1, 0, 1, i3), 0 !== this.getWidth(e3) || this.hasContent(e3) || this.setCellFromCodepoint(e3, 0, 1, i3);
            }
            replaceCells(e3, t3, i3, s3 = false) {
              if (s3) for (e3 && 2 === this.getWidth(e3 - 1) && !this.isProtected(e3 - 1) && this.setCellFromCodepoint(e3 - 1, 0, 1, i3), t3 < this.length && 2 === this.getWidth(t3 - 1) && !this.isProtected(t3) && this.setCellFromCodepoint(t3, 0, 1, i3); e3 < t3 && e3 < this.length; ) this.isProtected(e3) || this.setCell(e3, i3), e3++;
              else for (e3 && 2 === this.getWidth(e3 - 1) && this.setCellFromCodepoint(e3 - 1, 0, 1, i3), t3 < this.length && 2 === this.getWidth(t3 - 1) && this.setCellFromCodepoint(t3, 0, 1, i3); e3 < t3 && e3 < this.length; ) this.setCell(e3++, i3);
            }
            resize(e3, t3) {
              if (e3 === this.length) return 4 * this._data.length * 2 < this._data.buffer.byteLength;
              const i3 = 3 * e3;
              if (e3 > this.length) {
                if (this._data.buffer.byteLength >= 4 * i3) this._data = new Uint32Array(this._data.buffer, 0, i3);
                else {
                  const e4 = new Uint32Array(i3);
                  e4.set(this._data), this._data = e4;
                }
                for (let i4 = this.length; i4 < e3; ++i4) this.setCell(i4, t3);
              } else {
                this._data = this._data.subarray(0, i3);
                const t4 = Object.keys(this._combined);
                for (let i4 = 0; i4 < t4.length; i4++) {
                  const s4 = parseInt(t4[i4], 10);
                  s4 >= e3 && delete this._combined[s4];
                }
                const s3 = Object.keys(this._extendedAttrs);
                for (let t5 = 0; t5 < s3.length; t5++) {
                  const i4 = parseInt(s3[t5], 10);
                  i4 >= e3 && delete this._extendedAttrs[i4];
                }
              }
              return this.length = e3, 4 * i3 * 2 < this._data.buffer.byteLength;
            }
            cleanupMemory() {
              if (4 * this._data.length * 2 < this._data.buffer.byteLength) {
                const e3 = new Uint32Array(this._data.length);
                return e3.set(this._data), this._data = e3, 1;
              }
              return 0;
            }
            fill(e3, t3 = false) {
              if (t3) for (let t4 = 0; t4 < this.length; ++t4) this.isProtected(t4) || this.setCell(t4, e3);
              else {
                this._combined = {}, this._extendedAttrs = {};
                for (let t4 = 0; t4 < this.length; ++t4) this.setCell(t4, e3);
              }
            }
            copyFrom(e3) {
              this.length !== e3.length ? this._data = new Uint32Array(e3._data) : this._data.set(e3._data), this.length = e3.length, this._combined = {};
              for (const t3 in e3._combined) this._combined[t3] = e3._combined[t3];
              this._extendedAttrs = {};
              for (const t3 in e3._extendedAttrs) this._extendedAttrs[t3] = e3._extendedAttrs[t3];
              this.isWrapped = e3.isWrapped;
            }
            clone() {
              const e3 = new h(0);
              e3._data = new Uint32Array(this._data), e3.length = this.length;
              for (const t3 in this._combined) e3._combined[t3] = this._combined[t3];
              for (const t3 in this._extendedAttrs) e3._extendedAttrs[t3] = this._extendedAttrs[t3];
              return e3.isWrapped = this.isWrapped, e3;
            }
            getTrimmedLength() {
              for (let e3 = this.length - 1; e3 >= 0; --e3) if (4194303 & this._data[3 * e3 + 0]) return e3 + (this._data[3 * e3 + 0] >> 22);
              return 0;
            }
            getNoBgTrimmedLength() {
              for (let e3 = this.length - 1; e3 >= 0; --e3) if (4194303 & this._data[3 * e3 + 0] || 50331648 & this._data[3 * e3 + 2]) return e3 + (this._data[3 * e3 + 0] >> 22);
              return 0;
            }
            copyCellsFrom(e3, t3, i3, s3, r2) {
              const n2 = e3._data;
              if (r2) for (let r3 = s3 - 1; r3 >= 0; r3--) {
                for (let e4 = 0; e4 < 3; e4++) this._data[3 * (i3 + r3) + e4] = n2[3 * (t3 + r3) + e4];
                268435456 & n2[3 * (t3 + r3) + 2] && (this._extendedAttrs[i3 + r3] = e3._extendedAttrs[t3 + r3]);
              }
              else for (let r3 = 0; r3 < s3; r3++) {
                for (let e4 = 0; e4 < 3; e4++) this._data[3 * (i3 + r3) + e4] = n2[3 * (t3 + r3) + e4];
                268435456 & n2[3 * (t3 + r3) + 2] && (this._extendedAttrs[i3 + r3] = e3._extendedAttrs[t3 + r3]);
              }
              const o2 = Object.keys(e3._combined);
              for (let s4 = 0; s4 < o2.length; s4++) {
                const r3 = parseInt(o2[s4], 10);
                r3 >= t3 && (this._combined[r3 - t3 + i3] = e3._combined[r3]);
              }
            }
            translateToString(e3, t3, i3, s3) {
              t3 = t3 ?? 0, i3 = i3 ?? this.length, e3 && (i3 = Math.min(i3, this.getTrimmedLength())), s3 && (s3.length = 0);
              let r2 = "";
              for (; t3 < i3; ) {
                const e4 = this._data[3 * t3 + 0], i4 = 2097151 & e4, a2 = 2097152 & e4 ? this._combined[t3] : i4 ? (0, o.stringFromCodePoint)(i4) : n.WHITESPACE_CELL_CHAR;
                if (r2 += a2, s3) for (let e5 = 0; e5 < a2.length; ++e5) s3.push(t3);
                t3 += e4 >> 22 || 1;
              }
              return s3 && s3.push(t3), r2;
            }
          }
          t2.BufferLine = h;
        }, 4841: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.getRangeLength = void 0, t2.getRangeLength = function(e3, t3) {
            if (e3.start.y > e3.end.y) throw new Error(`Buffer range end (${e3.end.x}, ${e3.end.y}) cannot be before start (${e3.start.x}, ${e3.start.y})`);
            return t3 * (e3.end.y - e3.start.y) + (e3.end.x - e3.start.x + 1);
          };
        }, 4634: (e2, t2) => {
          function i2(e3, t3, i3) {
            if (t3 === e3.length - 1) return e3[t3].getTrimmedLength();
            const s2 = !e3[t3].hasContent(i3 - 1) && 1 === e3[t3].getWidth(i3 - 1), r = 2 === e3[t3 + 1].getWidth(0);
            return s2 && r ? i3 - 1 : i3;
          }
          Object.defineProperty(t2, "__esModule", { value: true }), t2.getWrappedLineTrimmedLength = t2.reflowSmallerGetNewLineLengths = t2.reflowLargerApplyNewLayout = t2.reflowLargerCreateNewLayout = t2.reflowLargerGetLinesToRemove = void 0, t2.reflowLargerGetLinesToRemove = function(e3, t3, s2, r, n) {
            const o = [];
            for (let a = 0; a < e3.length - 1; a++) {
              let h = a, c = e3.get(++h);
              if (!c.isWrapped) continue;
              const l = [e3.get(a)];
              for (; h < e3.length && c.isWrapped; ) l.push(c), c = e3.get(++h);
              if (r >= a && r < h) {
                a += l.length - 1;
                continue;
              }
              let d = 0, _ = i2(l, d, t3), u = 1, f = 0;
              for (; u < l.length; ) {
                const e4 = i2(l, u, t3), r2 = e4 - f, o2 = s2 - _, a2 = Math.min(r2, o2);
                l[d].copyCellsFrom(l[u], f, _, a2, false), _ += a2, _ === s2 && (d++, _ = 0), f += a2, f === e4 && (u++, f = 0), 0 === _ && 0 !== d && 2 === l[d - 1].getWidth(s2 - 1) && (l[d].copyCellsFrom(l[d - 1], s2 - 1, _++, 1, false), l[d - 1].setCell(s2 - 1, n));
              }
              l[d].replaceCells(_, s2, n);
              let v = 0;
              for (let e4 = l.length - 1; e4 > 0 && (e4 > d || 0 === l[e4].getTrimmedLength()); e4--) v++;
              v > 0 && (o.push(a + l.length - v), o.push(v)), a += l.length - 1;
            }
            return o;
          }, t2.reflowLargerCreateNewLayout = function(e3, t3) {
            const i3 = [];
            let s2 = 0, r = t3[s2], n = 0;
            for (let o = 0; o < e3.length; o++) if (r === o) {
              const i4 = t3[++s2];
              e3.onDeleteEmitter.fire({ index: o - n, amount: i4 }), o += i4 - 1, n += i4, r = t3[++s2];
            } else i3.push(o);
            return { layout: i3, countRemoved: n };
          }, t2.reflowLargerApplyNewLayout = function(e3, t3) {
            const i3 = [];
            for (let s2 = 0; s2 < t3.length; s2++) i3.push(e3.get(t3[s2]));
            for (let t4 = 0; t4 < i3.length; t4++) e3.set(t4, i3[t4]);
            e3.length = t3.length;
          }, t2.reflowSmallerGetNewLineLengths = function(e3, t3, s2) {
            const r = [], n = e3.map(((s3, r2) => i2(e3, r2, t3))).reduce(((e4, t4) => e4 + t4));
            let o = 0, a = 0, h = 0;
            for (; h < n; ) {
              if (n - h < s2) {
                r.push(n - h);
                break;
              }
              o += s2;
              const c = i2(e3, a, t3);
              o > c && (o -= c, a++);
              const l = 2 === e3[a].getWidth(o - 1);
              l && o--;
              const d = l ? s2 - 1 : s2;
              r.push(d), h += d;
            }
            return r;
          }, t2.getWrappedLineTrimmedLength = i2;
        }, 5295: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.BufferSet = void 0;
          const s2 = i2(8460), r = i2(844), n = i2(9092);
          class o extends r.Disposable {
            constructor(e3, t3) {
              super(), this._optionsService = e3, this._bufferService = t3, this._onBufferActivate = this.register(new s2.EventEmitter()), this.onBufferActivate = this._onBufferActivate.event, this.reset(), this.register(this._optionsService.onSpecificOptionChange("scrollback", (() => this.resize(this._bufferService.cols, this._bufferService.rows)))), this.register(this._optionsService.onSpecificOptionChange("tabStopWidth", (() => this.setupTabStops())));
            }
            reset() {
              this._normal = new n.Buffer(true, this._optionsService, this._bufferService), this._normal.fillViewportRows(), this._alt = new n.Buffer(false, this._optionsService, this._bufferService), this._activeBuffer = this._normal, this._onBufferActivate.fire({ activeBuffer: this._normal, inactiveBuffer: this._alt }), this.setupTabStops();
            }
            get alt() {
              return this._alt;
            }
            get active() {
              return this._activeBuffer;
            }
            get normal() {
              return this._normal;
            }
            activateNormalBuffer() {
              this._activeBuffer !== this._normal && (this._normal.x = this._alt.x, this._normal.y = this._alt.y, this._alt.clearAllMarkers(), this._alt.clear(), this._activeBuffer = this._normal, this._onBufferActivate.fire({ activeBuffer: this._normal, inactiveBuffer: this._alt }));
            }
            activateAltBuffer(e3) {
              this._activeBuffer !== this._alt && (this._alt.fillViewportRows(e3), this._alt.x = this._normal.x, this._alt.y = this._normal.y, this._activeBuffer = this._alt, this._onBufferActivate.fire({ activeBuffer: this._alt, inactiveBuffer: this._normal }));
            }
            resize(e3, t3) {
              this._normal.resize(e3, t3), this._alt.resize(e3, t3), this.setupTabStops(e3);
            }
            setupTabStops(e3) {
              this._normal.setupTabStops(e3), this._alt.setupTabStops(e3);
            }
          }
          t2.BufferSet = o;
        }, 511: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.CellData = void 0;
          const s2 = i2(482), r = i2(643), n = i2(3734);
          class o extends n.AttributeData {
            constructor() {
              super(...arguments), this.content = 0, this.fg = 0, this.bg = 0, this.extended = new n.ExtendedAttrs(), this.combinedData = "";
            }
            static fromCharData(e3) {
              const t3 = new o();
              return t3.setFromCharData(e3), t3;
            }
            isCombined() {
              return 2097152 & this.content;
            }
            getWidth() {
              return this.content >> 22;
            }
            getChars() {
              return 2097152 & this.content ? this.combinedData : 2097151 & this.content ? (0, s2.stringFromCodePoint)(2097151 & this.content) : "";
            }
            getCode() {
              return this.isCombined() ? this.combinedData.charCodeAt(this.combinedData.length - 1) : 2097151 & this.content;
            }
            setFromCharData(e3) {
              this.fg = e3[r.CHAR_DATA_ATTR_INDEX], this.bg = 0;
              let t3 = false;
              if (e3[r.CHAR_DATA_CHAR_INDEX].length > 2) t3 = true;
              else if (2 === e3[r.CHAR_DATA_CHAR_INDEX].length) {
                const i3 = e3[r.CHAR_DATA_CHAR_INDEX].charCodeAt(0);
                if (55296 <= i3 && i3 <= 56319) {
                  const s3 = e3[r.CHAR_DATA_CHAR_INDEX].charCodeAt(1);
                  56320 <= s3 && s3 <= 57343 ? this.content = 1024 * (i3 - 55296) + s3 - 56320 + 65536 | e3[r.CHAR_DATA_WIDTH_INDEX] << 22 : t3 = true;
                } else t3 = true;
              } else this.content = e3[r.CHAR_DATA_CHAR_INDEX].charCodeAt(0) | e3[r.CHAR_DATA_WIDTH_INDEX] << 22;
              t3 && (this.combinedData = e3[r.CHAR_DATA_CHAR_INDEX], this.content = 2097152 | e3[r.CHAR_DATA_WIDTH_INDEX] << 22);
            }
            getAsCharData() {
              return [this.fg, this.getChars(), this.getWidth(), this.getCode()];
            }
          }
          t2.CellData = o;
        }, 643: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.WHITESPACE_CELL_CODE = t2.WHITESPACE_CELL_WIDTH = t2.WHITESPACE_CELL_CHAR = t2.NULL_CELL_CODE = t2.NULL_CELL_WIDTH = t2.NULL_CELL_CHAR = t2.CHAR_DATA_CODE_INDEX = t2.CHAR_DATA_WIDTH_INDEX = t2.CHAR_DATA_CHAR_INDEX = t2.CHAR_DATA_ATTR_INDEX = t2.DEFAULT_EXT = t2.DEFAULT_ATTR = t2.DEFAULT_COLOR = void 0, t2.DEFAULT_COLOR = 0, t2.DEFAULT_ATTR = 256 | t2.DEFAULT_COLOR << 9, t2.DEFAULT_EXT = 0, t2.CHAR_DATA_ATTR_INDEX = 0, t2.CHAR_DATA_CHAR_INDEX = 1, t2.CHAR_DATA_WIDTH_INDEX = 2, t2.CHAR_DATA_CODE_INDEX = 3, t2.NULL_CELL_CHAR = "", t2.NULL_CELL_WIDTH = 1, t2.NULL_CELL_CODE = 0, t2.WHITESPACE_CELL_CHAR = " ", t2.WHITESPACE_CELL_WIDTH = 1, t2.WHITESPACE_CELL_CODE = 32;
        }, 4863: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.Marker = void 0;
          const s2 = i2(8460), r = i2(844);
          class n {
            get id() {
              return this._id;
            }
            constructor(e3) {
              this.line = e3, this.isDisposed = false, this._disposables = [], this._id = n._nextId++, this._onDispose = this.register(new s2.EventEmitter()), this.onDispose = this._onDispose.event;
            }
            dispose() {
              this.isDisposed || (this.isDisposed = true, this.line = -1, this._onDispose.fire(), (0, r.disposeArray)(this._disposables), this._disposables.length = 0);
            }
            register(e3) {
              return this._disposables.push(e3), e3;
            }
          }
          t2.Marker = n, n._nextId = 1;
        }, 7116: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.DEFAULT_CHARSET = t2.CHARSETS = void 0, t2.CHARSETS = {}, t2.DEFAULT_CHARSET = t2.CHARSETS.B, t2.CHARSETS[0] = { "`": "\u25C6", a: "\u2592", b: "\u2409", c: "\u240C", d: "\u240D", e: "\u240A", f: "\xB0", g: "\xB1", h: "\u2424", i: "\u240B", j: "\u2518", k: "\u2510", l: "\u250C", m: "\u2514", n: "\u253C", o: "\u23BA", p: "\u23BB", q: "\u2500", r: "\u23BC", s: "\u23BD", t: "\u251C", u: "\u2524", v: "\u2534", w: "\u252C", x: "\u2502", y: "\u2264", z: "\u2265", "{": "\u03C0", "|": "\u2260", "}": "\xA3", "~": "\xB7" }, t2.CHARSETS.A = { "#": "\xA3" }, t2.CHARSETS.B = void 0, t2.CHARSETS[4] = { "#": "\xA3", "@": "\xBE", "[": "ij", "\\": "\xBD", "]": "|", "{": "\xA8", "|": "f", "}": "\xBC", "~": "\xB4" }, t2.CHARSETS.C = t2.CHARSETS[5] = { "[": "\xC4", "\\": "\xD6", "]": "\xC5", "^": "\xDC", "`": "\xE9", "{": "\xE4", "|": "\xF6", "}": "\xE5", "~": "\xFC" }, t2.CHARSETS.R = { "#": "\xA3", "@": "\xE0", "[": "\xB0", "\\": "\xE7", "]": "\xA7", "{": "\xE9", "|": "\xF9", "}": "\xE8", "~": "\xA8" }, t2.CHARSETS.Q = { "@": "\xE0", "[": "\xE2", "\\": "\xE7", "]": "\xEA", "^": "\xEE", "`": "\xF4", "{": "\xE9", "|": "\xF9", "}": "\xE8", "~": "\xFB" }, t2.CHARSETS.K = { "@": "\xA7", "[": "\xC4", "\\": "\xD6", "]": "\xDC", "{": "\xE4", "|": "\xF6", "}": "\xFC", "~": "\xDF" }, t2.CHARSETS.Y = { "#": "\xA3", "@": "\xA7", "[": "\xB0", "\\": "\xE7", "]": "\xE9", "`": "\xF9", "{": "\xE0", "|": "\xF2", "}": "\xE8", "~": "\xEC" }, t2.CHARSETS.E = t2.CHARSETS[6] = { "@": "\xC4", "[": "\xC6", "\\": "\xD8", "]": "\xC5", "^": "\xDC", "`": "\xE4", "{": "\xE6", "|": "\xF8", "}": "\xE5", "~": "\xFC" }, t2.CHARSETS.Z = { "#": "\xA3", "@": "\xA7", "[": "\xA1", "\\": "\xD1", "]": "\xBF", "{": "\xB0", "|": "\xF1", "}": "\xE7" }, t2.CHARSETS.H = t2.CHARSETS[7] = { "@": "\xC9", "[": "\xC4", "\\": "\xD6", "]": "\xC5", "^": "\xDC", "`": "\xE9", "{": "\xE4", "|": "\xF6", "}": "\xE5", "~": "\xFC" }, t2.CHARSETS["="] = { "#": "\xF9", "@": "\xE0", "[": "\xE9", "\\": "\xE7", "]": "\xEA", "^": "\xEE", _: "\xE8", "`": "\xF4", "{": "\xE4", "|": "\xF6", "}": "\xFC", "~": "\xFB" };
        }, 2584: (e2, t2) => {
          var i2, s2, r;
          Object.defineProperty(t2, "__esModule", { value: true }), t2.C1_ESCAPED = t2.C1 = t2.C0 = void 0, (function(e3) {
            e3.NUL = "\0", e3.SOH = "", e3.STX = "", e3.ETX = "", e3.EOT = "", e3.ENQ = "", e3.ACK = "", e3.BEL = "\x07", e3.BS = "\b", e3.HT = "	", e3.LF = "\n", e3.VT = "\v", e3.FF = "\f", e3.CR = "\r", e3.SO = "", e3.SI = "", e3.DLE = "", e3.DC1 = "", e3.DC2 = "", e3.DC3 = "", e3.DC4 = "", e3.NAK = "", e3.SYN = "", e3.ETB = "", e3.CAN = "", e3.EM = "", e3.SUB = "", e3.ESC = "\x1B", e3.FS = "", e3.GS = "", e3.RS = "", e3.US = "", e3.SP = " ", e3.DEL = "\x7F";
          })(i2 || (t2.C0 = i2 = {})), (function(e3) {
            e3.PAD = "\x80", e3.HOP = "\x81", e3.BPH = "\x82", e3.NBH = "\x83", e3.IND = "\x84", e3.NEL = "\x85", e3.SSA = "\x86", e3.ESA = "\x87", e3.HTS = "\x88", e3.HTJ = "\x89", e3.VTS = "\x8A", e3.PLD = "\x8B", e3.PLU = "\x8C", e3.RI = "\x8D", e3.SS2 = "\x8E", e3.SS3 = "\x8F", e3.DCS = "\x90", e3.PU1 = "\x91", e3.PU2 = "\x92", e3.STS = "\x93", e3.CCH = "\x94", e3.MW = "\x95", e3.SPA = "\x96", e3.EPA = "\x97", e3.SOS = "\x98", e3.SGCI = "\x99", e3.SCI = "\x9A", e3.CSI = "\x9B", e3.ST = "\x9C", e3.OSC = "\x9D", e3.PM = "\x9E", e3.APC = "\x9F";
          })(s2 || (t2.C1 = s2 = {})), (function(e3) {
            e3.ST = `${i2.ESC}\\`;
          })(r || (t2.C1_ESCAPED = r = {}));
        }, 7399: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.evaluateKeyboardEvent = void 0;
          const s2 = i2(2584), r = { 48: ["0", ")"], 49: ["1", "!"], 50: ["2", "@"], 51: ["3", "#"], 52: ["4", "$"], 53: ["5", "%"], 54: ["6", "^"], 55: ["7", "&"], 56: ["8", "*"], 57: ["9", "("], 186: [";", ":"], 187: ["=", "+"], 188: [",", "<"], 189: ["-", "_"], 190: [".", ">"], 191: ["/", "?"], 192: ["`", "~"], 219: ["[", "{"], 220: ["\\", "|"], 221: ["]", "}"], 222: ["'", '"'] };
          t2.evaluateKeyboardEvent = function(e3, t3, i3, n) {
            const o = { type: 0, cancel: false, key: void 0 }, a = (e3.shiftKey ? 1 : 0) | (e3.altKey ? 2 : 0) | (e3.ctrlKey ? 4 : 0) | (e3.metaKey ? 8 : 0);
            switch (e3.keyCode) {
              case 0:
                "UIKeyInputUpArrow" === e3.key ? o.key = t3 ? s2.C0.ESC + "OA" : s2.C0.ESC + "[A" : "UIKeyInputLeftArrow" === e3.key ? o.key = t3 ? s2.C0.ESC + "OD" : s2.C0.ESC + "[D" : "UIKeyInputRightArrow" === e3.key ? o.key = t3 ? s2.C0.ESC + "OC" : s2.C0.ESC + "[C" : "UIKeyInputDownArrow" === e3.key && (o.key = t3 ? s2.C0.ESC + "OB" : s2.C0.ESC + "[B");
                break;
              case 8:
                o.key = e3.ctrlKey ? "\b" : s2.C0.DEL, e3.altKey && (o.key = s2.C0.ESC + o.key);
                break;
              case 9:
                if (e3.shiftKey) {
                  o.key = s2.C0.ESC + "[Z";
                  break;
                }
                o.key = s2.C0.HT, o.cancel = true;
                break;
              case 13:
                o.key = e3.altKey ? s2.C0.ESC + s2.C0.CR : s2.C0.CR, o.cancel = true;
                break;
              case 27:
                o.key = s2.C0.ESC, e3.altKey && (o.key = s2.C0.ESC + s2.C0.ESC), o.cancel = true;
                break;
              case 37:
                if (e3.metaKey) break;
                a ? (o.key = s2.C0.ESC + "[1;" + (a + 1) + "D", o.key === s2.C0.ESC + "[1;3D" && (o.key = s2.C0.ESC + (i3 ? "b" : "[1;5D"))) : o.key = t3 ? s2.C0.ESC + "OD" : s2.C0.ESC + "[D";
                break;
              case 39:
                if (e3.metaKey) break;
                a ? (o.key = s2.C0.ESC + "[1;" + (a + 1) + "C", o.key === s2.C0.ESC + "[1;3C" && (o.key = s2.C0.ESC + (i3 ? "f" : "[1;5C"))) : o.key = t3 ? s2.C0.ESC + "OC" : s2.C0.ESC + "[C";
                break;
              case 38:
                if (e3.metaKey) break;
                a ? (o.key = s2.C0.ESC + "[1;" + (a + 1) + "A", i3 || o.key !== s2.C0.ESC + "[1;3A" || (o.key = s2.C0.ESC + "[1;5A")) : o.key = t3 ? s2.C0.ESC + "OA" : s2.C0.ESC + "[A";
                break;
              case 40:
                if (e3.metaKey) break;
                a ? (o.key = s2.C0.ESC + "[1;" + (a + 1) + "B", i3 || o.key !== s2.C0.ESC + "[1;3B" || (o.key = s2.C0.ESC + "[1;5B")) : o.key = t3 ? s2.C0.ESC + "OB" : s2.C0.ESC + "[B";
                break;
              case 45:
                e3.shiftKey || e3.ctrlKey || (o.key = s2.C0.ESC + "[2~");
                break;
              case 46:
                o.key = a ? s2.C0.ESC + "[3;" + (a + 1) + "~" : s2.C0.ESC + "[3~";
                break;
              case 36:
                o.key = a ? s2.C0.ESC + "[1;" + (a + 1) + "H" : t3 ? s2.C0.ESC + "OH" : s2.C0.ESC + "[H";
                break;
              case 35:
                o.key = a ? s2.C0.ESC + "[1;" + (a + 1) + "F" : t3 ? s2.C0.ESC + "OF" : s2.C0.ESC + "[F";
                break;
              case 33:
                e3.shiftKey ? o.type = 2 : e3.ctrlKey ? o.key = s2.C0.ESC + "[5;" + (a + 1) + "~" : o.key = s2.C0.ESC + "[5~";
                break;
              case 34:
                e3.shiftKey ? o.type = 3 : e3.ctrlKey ? o.key = s2.C0.ESC + "[6;" + (a + 1) + "~" : o.key = s2.C0.ESC + "[6~";
                break;
              case 112:
                o.key = a ? s2.C0.ESC + "[1;" + (a + 1) + "P" : s2.C0.ESC + "OP";
                break;
              case 113:
                o.key = a ? s2.C0.ESC + "[1;" + (a + 1) + "Q" : s2.C0.ESC + "OQ";
                break;
              case 114:
                o.key = a ? s2.C0.ESC + "[1;" + (a + 1) + "R" : s2.C0.ESC + "OR";
                break;
              case 115:
                o.key = a ? s2.C0.ESC + "[1;" + (a + 1) + "S" : s2.C0.ESC + "OS";
                break;
              case 116:
                o.key = a ? s2.C0.ESC + "[15;" + (a + 1) + "~" : s2.C0.ESC + "[15~";
                break;
              case 117:
                o.key = a ? s2.C0.ESC + "[17;" + (a + 1) + "~" : s2.C0.ESC + "[17~";
                break;
              case 118:
                o.key = a ? s2.C0.ESC + "[18;" + (a + 1) + "~" : s2.C0.ESC + "[18~";
                break;
              case 119:
                o.key = a ? s2.C0.ESC + "[19;" + (a + 1) + "~" : s2.C0.ESC + "[19~";
                break;
              case 120:
                o.key = a ? s2.C0.ESC + "[20;" + (a + 1) + "~" : s2.C0.ESC + "[20~";
                break;
              case 121:
                o.key = a ? s2.C0.ESC + "[21;" + (a + 1) + "~" : s2.C0.ESC + "[21~";
                break;
              case 122:
                o.key = a ? s2.C0.ESC + "[23;" + (a + 1) + "~" : s2.C0.ESC + "[23~";
                break;
              case 123:
                o.key = a ? s2.C0.ESC + "[24;" + (a + 1) + "~" : s2.C0.ESC + "[24~";
                break;
              default:
                if (!e3.ctrlKey || e3.shiftKey || e3.altKey || e3.metaKey) if (i3 && !n || !e3.altKey || e3.metaKey) !i3 || e3.altKey || e3.ctrlKey || e3.shiftKey || !e3.metaKey ? e3.key && !e3.ctrlKey && !e3.altKey && !e3.metaKey && e3.keyCode >= 48 && 1 === e3.key.length ? o.key = e3.key : e3.key && e3.ctrlKey && ("_" === e3.key && (o.key = s2.C0.US), "@" === e3.key && (o.key = s2.C0.NUL)) : 65 === e3.keyCode && (o.type = 1);
                else {
                  const t4 = r[e3.keyCode], i4 = t4?.[e3.shiftKey ? 1 : 0];
                  if (i4) o.key = s2.C0.ESC + i4;
                  else if (e3.keyCode >= 65 && e3.keyCode <= 90) {
                    const t5 = e3.ctrlKey ? e3.keyCode - 64 : e3.keyCode + 32;
                    let i5 = String.fromCharCode(t5);
                    e3.shiftKey && (i5 = i5.toUpperCase()), o.key = s2.C0.ESC + i5;
                  } else if (32 === e3.keyCode) o.key = s2.C0.ESC + (e3.ctrlKey ? s2.C0.NUL : " ");
                  else if ("Dead" === e3.key && e3.code.startsWith("Key")) {
                    let t5 = e3.code.slice(3, 4);
                    e3.shiftKey || (t5 = t5.toLowerCase()), o.key = s2.C0.ESC + t5, o.cancel = true;
                  }
                }
                else e3.keyCode >= 65 && e3.keyCode <= 90 ? o.key = String.fromCharCode(e3.keyCode - 64) : 32 === e3.keyCode ? o.key = s2.C0.NUL : e3.keyCode >= 51 && e3.keyCode <= 55 ? o.key = String.fromCharCode(e3.keyCode - 51 + 27) : 56 === e3.keyCode ? o.key = s2.C0.DEL : 219 === e3.keyCode ? o.key = s2.C0.ESC : 220 === e3.keyCode ? o.key = s2.C0.FS : 221 === e3.keyCode && (o.key = s2.C0.GS);
            }
            return o;
          };
        }, 482: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.Utf8ToUtf32 = t2.StringToUtf32 = t2.utf32ToString = t2.stringFromCodePoint = void 0, t2.stringFromCodePoint = function(e3) {
            return e3 > 65535 ? (e3 -= 65536, String.fromCharCode(55296 + (e3 >> 10)) + String.fromCharCode(e3 % 1024 + 56320)) : String.fromCharCode(e3);
          }, t2.utf32ToString = function(e3, t3 = 0, i2 = e3.length) {
            let s2 = "";
            for (let r = t3; r < i2; ++r) {
              let t4 = e3[r];
              t4 > 65535 ? (t4 -= 65536, s2 += String.fromCharCode(55296 + (t4 >> 10)) + String.fromCharCode(t4 % 1024 + 56320)) : s2 += String.fromCharCode(t4);
            }
            return s2;
          }, t2.StringToUtf32 = class {
            constructor() {
              this._interim = 0;
            }
            clear() {
              this._interim = 0;
            }
            decode(e3, t3) {
              const i2 = e3.length;
              if (!i2) return 0;
              let s2 = 0, r = 0;
              if (this._interim) {
                const i3 = e3.charCodeAt(r++);
                56320 <= i3 && i3 <= 57343 ? t3[s2++] = 1024 * (this._interim - 55296) + i3 - 56320 + 65536 : (t3[s2++] = this._interim, t3[s2++] = i3), this._interim = 0;
              }
              for (let n = r; n < i2; ++n) {
                const r2 = e3.charCodeAt(n);
                if (55296 <= r2 && r2 <= 56319) {
                  if (++n >= i2) return this._interim = r2, s2;
                  const o = e3.charCodeAt(n);
                  56320 <= o && o <= 57343 ? t3[s2++] = 1024 * (r2 - 55296) + o - 56320 + 65536 : (t3[s2++] = r2, t3[s2++] = o);
                } else 65279 !== r2 && (t3[s2++] = r2);
              }
              return s2;
            }
          }, t2.Utf8ToUtf32 = class {
            constructor() {
              this.interim = new Uint8Array(3);
            }
            clear() {
              this.interim.fill(0);
            }
            decode(e3, t3) {
              const i2 = e3.length;
              if (!i2) return 0;
              let s2, r, n, o, a = 0, h = 0, c = 0;
              if (this.interim[0]) {
                let s3 = false, r2 = this.interim[0];
                r2 &= 192 == (224 & r2) ? 31 : 224 == (240 & r2) ? 15 : 7;
                let n2, o2 = 0;
                for (; (n2 = 63 & this.interim[++o2]) && o2 < 4; ) r2 <<= 6, r2 |= n2;
                const h2 = 192 == (224 & this.interim[0]) ? 2 : 224 == (240 & this.interim[0]) ? 3 : 4, l2 = h2 - o2;
                for (; c < l2; ) {
                  if (c >= i2) return 0;
                  if (n2 = e3[c++], 128 != (192 & n2)) {
                    c--, s3 = true;
                    break;
                  }
                  this.interim[o2++] = n2, r2 <<= 6, r2 |= 63 & n2;
                }
                s3 || (2 === h2 ? r2 < 128 ? c-- : t3[a++] = r2 : 3 === h2 ? r2 < 2048 || r2 >= 55296 && r2 <= 57343 || 65279 === r2 || (t3[a++] = r2) : r2 < 65536 || r2 > 1114111 || (t3[a++] = r2)), this.interim.fill(0);
              }
              const l = i2 - 4;
              let d = c;
              for (; d < i2; ) {
                for (; !(!(d < l) || 128 & (s2 = e3[d]) || 128 & (r = e3[d + 1]) || 128 & (n = e3[d + 2]) || 128 & (o = e3[d + 3])); ) t3[a++] = s2, t3[a++] = r, t3[a++] = n, t3[a++] = o, d += 4;
                if (s2 = e3[d++], s2 < 128) t3[a++] = s2;
                else if (192 == (224 & s2)) {
                  if (d >= i2) return this.interim[0] = s2, a;
                  if (r = e3[d++], 128 != (192 & r)) {
                    d--;
                    continue;
                  }
                  if (h = (31 & s2) << 6 | 63 & r, h < 128) {
                    d--;
                    continue;
                  }
                  t3[a++] = h;
                } else if (224 == (240 & s2)) {
                  if (d >= i2) return this.interim[0] = s2, a;
                  if (r = e3[d++], 128 != (192 & r)) {
                    d--;
                    continue;
                  }
                  if (d >= i2) return this.interim[0] = s2, this.interim[1] = r, a;
                  if (n = e3[d++], 128 != (192 & n)) {
                    d--;
                    continue;
                  }
                  if (h = (15 & s2) << 12 | (63 & r) << 6 | 63 & n, h < 2048 || h >= 55296 && h <= 57343 || 65279 === h) continue;
                  t3[a++] = h;
                } else if (240 == (248 & s2)) {
                  if (d >= i2) return this.interim[0] = s2, a;
                  if (r = e3[d++], 128 != (192 & r)) {
                    d--;
                    continue;
                  }
                  if (d >= i2) return this.interim[0] = s2, this.interim[1] = r, a;
                  if (n = e3[d++], 128 != (192 & n)) {
                    d--;
                    continue;
                  }
                  if (d >= i2) return this.interim[0] = s2, this.interim[1] = r, this.interim[2] = n, a;
                  if (o = e3[d++], 128 != (192 & o)) {
                    d--;
                    continue;
                  }
                  if (h = (7 & s2) << 18 | (63 & r) << 12 | (63 & n) << 6 | 63 & o, h < 65536 || h > 1114111) continue;
                  t3[a++] = h;
                }
              }
              return a;
            }
          };
        }, 225: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.UnicodeV6 = void 0;
          const s2 = i2(1480), r = [[768, 879], [1155, 1158], [1160, 1161], [1425, 1469], [1471, 1471], [1473, 1474], [1476, 1477], [1479, 1479], [1536, 1539], [1552, 1557], [1611, 1630], [1648, 1648], [1750, 1764], [1767, 1768], [1770, 1773], [1807, 1807], [1809, 1809], [1840, 1866], [1958, 1968], [2027, 2035], [2305, 2306], [2364, 2364], [2369, 2376], [2381, 2381], [2385, 2388], [2402, 2403], [2433, 2433], [2492, 2492], [2497, 2500], [2509, 2509], [2530, 2531], [2561, 2562], [2620, 2620], [2625, 2626], [2631, 2632], [2635, 2637], [2672, 2673], [2689, 2690], [2748, 2748], [2753, 2757], [2759, 2760], [2765, 2765], [2786, 2787], [2817, 2817], [2876, 2876], [2879, 2879], [2881, 2883], [2893, 2893], [2902, 2902], [2946, 2946], [3008, 3008], [3021, 3021], [3134, 3136], [3142, 3144], [3146, 3149], [3157, 3158], [3260, 3260], [3263, 3263], [3270, 3270], [3276, 3277], [3298, 3299], [3393, 3395], [3405, 3405], [3530, 3530], [3538, 3540], [3542, 3542], [3633, 3633], [3636, 3642], [3655, 3662], [3761, 3761], [3764, 3769], [3771, 3772], [3784, 3789], [3864, 3865], [3893, 3893], [3895, 3895], [3897, 3897], [3953, 3966], [3968, 3972], [3974, 3975], [3984, 3991], [3993, 4028], [4038, 4038], [4141, 4144], [4146, 4146], [4150, 4151], [4153, 4153], [4184, 4185], [4448, 4607], [4959, 4959], [5906, 5908], [5938, 5940], [5970, 5971], [6002, 6003], [6068, 6069], [6071, 6077], [6086, 6086], [6089, 6099], [6109, 6109], [6155, 6157], [6313, 6313], [6432, 6434], [6439, 6440], [6450, 6450], [6457, 6459], [6679, 6680], [6912, 6915], [6964, 6964], [6966, 6970], [6972, 6972], [6978, 6978], [7019, 7027], [7616, 7626], [7678, 7679], [8203, 8207], [8234, 8238], [8288, 8291], [8298, 8303], [8400, 8431], [12330, 12335], [12441, 12442], [43014, 43014], [43019, 43019], [43045, 43046], [64286, 64286], [65024, 65039], [65056, 65059], [65279, 65279], [65529, 65531]], n = [[68097, 68099], [68101, 68102], [68108, 68111], [68152, 68154], [68159, 68159], [119143, 119145], [119155, 119170], [119173, 119179], [119210, 119213], [119362, 119364], [917505, 917505], [917536, 917631], [917760, 917999]];
          let o;
          t2.UnicodeV6 = class {
            constructor() {
              if (this.version = "6", !o) {
                o = new Uint8Array(65536), o.fill(1), o[0] = 0, o.fill(0, 1, 32), o.fill(0, 127, 160), o.fill(2, 4352, 4448), o[9001] = 2, o[9002] = 2, o.fill(2, 11904, 42192), o[12351] = 1, o.fill(2, 44032, 55204), o.fill(2, 63744, 64256), o.fill(2, 65040, 65050), o.fill(2, 65072, 65136), o.fill(2, 65280, 65377), o.fill(2, 65504, 65511);
                for (let e3 = 0; e3 < r.length; ++e3) o.fill(0, r[e3][0], r[e3][1] + 1);
              }
            }
            wcwidth(e3) {
              return e3 < 32 ? 0 : e3 < 127 ? 1 : e3 < 65536 ? o[e3] : (function(e4, t3) {
                let i3, s3 = 0, r2 = t3.length - 1;
                if (e4 < t3[0][0] || e4 > t3[r2][1]) return false;
                for (; r2 >= s3; ) if (i3 = s3 + r2 >> 1, e4 > t3[i3][1]) s3 = i3 + 1;
                else {
                  if (!(e4 < t3[i3][0])) return true;
                  r2 = i3 - 1;
                }
                return false;
              })(e3, n) ? 0 : e3 >= 131072 && e3 <= 196605 || e3 >= 196608 && e3 <= 262141 ? 2 : 1;
            }
            charProperties(e3, t3) {
              let i3 = this.wcwidth(e3), r2 = 0 === i3 && 0 !== t3;
              if (r2) {
                const e4 = s2.UnicodeService.extractWidth(t3);
                0 === e4 ? r2 = false : e4 > i3 && (i3 = e4);
              }
              return s2.UnicodeService.createPropertyValue(0, i3, r2);
            }
          };
        }, 5981: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.WriteBuffer = void 0;
          const s2 = i2(8460), r = i2(844);
          class n extends r.Disposable {
            constructor(e3) {
              super(), this._action = e3, this._writeBuffer = [], this._callbacks = [], this._pendingData = 0, this._bufferOffset = 0, this._isSyncWriting = false, this._syncCalls = 0, this._didUserInput = false, this._onWriteParsed = this.register(new s2.EventEmitter()), this.onWriteParsed = this._onWriteParsed.event;
            }
            handleUserInput() {
              this._didUserInput = true;
            }
            writeSync(e3, t3) {
              if (void 0 !== t3 && this._syncCalls > t3) return void (this._syncCalls = 0);
              if (this._pendingData += e3.length, this._writeBuffer.push(e3), this._callbacks.push(void 0), this._syncCalls++, this._isSyncWriting) return;
              let i3;
              for (this._isSyncWriting = true; i3 = this._writeBuffer.shift(); ) {
                this._action(i3);
                const e4 = this._callbacks.shift();
                e4 && e4();
              }
              this._pendingData = 0, this._bufferOffset = 2147483647, this._isSyncWriting = false, this._syncCalls = 0;
            }
            write(e3, t3) {
              if (this._pendingData > 5e7) throw new Error("write data discarded, use flow control to avoid losing data");
              if (!this._writeBuffer.length) {
                if (this._bufferOffset = 0, this._didUserInput) return this._didUserInput = false, this._pendingData += e3.length, this._writeBuffer.push(e3), this._callbacks.push(t3), void this._innerWrite();
                setTimeout((() => this._innerWrite()));
              }
              this._pendingData += e3.length, this._writeBuffer.push(e3), this._callbacks.push(t3);
            }
            _innerWrite(e3 = 0, t3 = true) {
              const i3 = e3 || Date.now();
              for (; this._writeBuffer.length > this._bufferOffset; ) {
                const e4 = this._writeBuffer[this._bufferOffset], s3 = this._action(e4, t3);
                if (s3) {
                  const e5 = (e6) => Date.now() - i3 >= 12 ? setTimeout((() => this._innerWrite(0, e6))) : this._innerWrite(i3, e6);
                  return void s3.catch(((e6) => (queueMicrotask((() => {
                    throw e6;
                  })), Promise.resolve(false)))).then(e5);
                }
                const r2 = this._callbacks[this._bufferOffset];
                if (r2 && r2(), this._bufferOffset++, this._pendingData -= e4.length, Date.now() - i3 >= 12) break;
              }
              this._writeBuffer.length > this._bufferOffset ? (this._bufferOffset > 50 && (this._writeBuffer = this._writeBuffer.slice(this._bufferOffset), this._callbacks = this._callbacks.slice(this._bufferOffset), this._bufferOffset = 0), setTimeout((() => this._innerWrite()))) : (this._writeBuffer.length = 0, this._callbacks.length = 0, this._pendingData = 0, this._bufferOffset = 0), this._onWriteParsed.fire();
            }
          }
          t2.WriteBuffer = n;
        }, 5941: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.toRgbString = t2.parseColor = void 0;
          const i2 = /^([\da-f])\/([\da-f])\/([\da-f])$|^([\da-f]{2})\/([\da-f]{2})\/([\da-f]{2})$|^([\da-f]{3})\/([\da-f]{3})\/([\da-f]{3})$|^([\da-f]{4})\/([\da-f]{4})\/([\da-f]{4})$/, s2 = /^[\da-f]+$/;
          function r(e3, t3) {
            const i3 = e3.toString(16), s3 = i3.length < 2 ? "0" + i3 : i3;
            switch (t3) {
              case 4:
                return i3[0];
              case 8:
                return s3;
              case 12:
                return (s3 + s3).slice(0, 3);
              default:
                return s3 + s3;
            }
          }
          t2.parseColor = function(e3) {
            if (!e3) return;
            let t3 = e3.toLowerCase();
            if (0 === t3.indexOf("rgb:")) {
              t3 = t3.slice(4);
              const e4 = i2.exec(t3);
              if (e4) {
                const t4 = e4[1] ? 15 : e4[4] ? 255 : e4[7] ? 4095 : 65535;
                return [Math.round(parseInt(e4[1] || e4[4] || e4[7] || e4[10], 16) / t4 * 255), Math.round(parseInt(e4[2] || e4[5] || e4[8] || e4[11], 16) / t4 * 255), Math.round(parseInt(e4[3] || e4[6] || e4[9] || e4[12], 16) / t4 * 255)];
              }
            } else if (0 === t3.indexOf("#") && (t3 = t3.slice(1), s2.exec(t3) && [3, 6, 9, 12].includes(t3.length))) {
              const e4 = t3.length / 3, i3 = [0, 0, 0];
              for (let s3 = 0; s3 < 3; ++s3) {
                const r2 = parseInt(t3.slice(e4 * s3, e4 * s3 + e4), 16);
                i3[s3] = 1 === e4 ? r2 << 4 : 2 === e4 ? r2 : 3 === e4 ? r2 >> 4 : r2 >> 8;
              }
              return i3;
            }
          }, t2.toRgbString = function(e3, t3 = 16) {
            const [i3, s3, n] = e3;
            return `rgb:${r(i3, t3)}/${r(s3, t3)}/${r(n, t3)}`;
          };
        }, 5770: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.PAYLOAD_LIMIT = void 0, t2.PAYLOAD_LIMIT = 1e7;
        }, 6351: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.DcsHandler = t2.DcsParser = void 0;
          const s2 = i2(482), r = i2(8742), n = i2(5770), o = [];
          t2.DcsParser = class {
            constructor() {
              this._handlers = /* @__PURE__ */ Object.create(null), this._active = o, this._ident = 0, this._handlerFb = () => {
              }, this._stack = { paused: false, loopPosition: 0, fallThrough: false };
            }
            dispose() {
              this._handlers = /* @__PURE__ */ Object.create(null), this._handlerFb = () => {
              }, this._active = o;
            }
            registerHandler(e3, t3) {
              void 0 === this._handlers[e3] && (this._handlers[e3] = []);
              const i3 = this._handlers[e3];
              return i3.push(t3), { dispose: () => {
                const e4 = i3.indexOf(t3);
                -1 !== e4 && i3.splice(e4, 1);
              } };
            }
            clearHandler(e3) {
              this._handlers[e3] && delete this._handlers[e3];
            }
            setHandlerFallback(e3) {
              this._handlerFb = e3;
            }
            reset() {
              if (this._active.length) for (let e3 = this._stack.paused ? this._stack.loopPosition - 1 : this._active.length - 1; e3 >= 0; --e3) this._active[e3].unhook(false);
              this._stack.paused = false, this._active = o, this._ident = 0;
            }
            hook(e3, t3) {
              if (this.reset(), this._ident = e3, this._active = this._handlers[e3] || o, this._active.length) for (let e4 = this._active.length - 1; e4 >= 0; e4--) this._active[e4].hook(t3);
              else this._handlerFb(this._ident, "HOOK", t3);
            }
            put(e3, t3, i3) {
              if (this._active.length) for (let s3 = this._active.length - 1; s3 >= 0; s3--) this._active[s3].put(e3, t3, i3);
              else this._handlerFb(this._ident, "PUT", (0, s2.utf32ToString)(e3, t3, i3));
            }
            unhook(e3, t3 = true) {
              if (this._active.length) {
                let i3 = false, s3 = this._active.length - 1, r2 = false;
                if (this._stack.paused && (s3 = this._stack.loopPosition - 1, i3 = t3, r2 = this._stack.fallThrough, this._stack.paused = false), !r2 && false === i3) {
                  for (; s3 >= 0 && (i3 = this._active[s3].unhook(e3), true !== i3); s3--) if (i3 instanceof Promise) return this._stack.paused = true, this._stack.loopPosition = s3, this._stack.fallThrough = false, i3;
                  s3--;
                }
                for (; s3 >= 0; s3--) if (i3 = this._active[s3].unhook(false), i3 instanceof Promise) return this._stack.paused = true, this._stack.loopPosition = s3, this._stack.fallThrough = true, i3;
              } else this._handlerFb(this._ident, "UNHOOK", e3);
              this._active = o, this._ident = 0;
            }
          };
          const a = new r.Params();
          a.addParam(0), t2.DcsHandler = class {
            constructor(e3) {
              this._handler = e3, this._data = "", this._params = a, this._hitLimit = false;
            }
            hook(e3) {
              this._params = e3.length > 1 || e3.params[0] ? e3.clone() : a, this._data = "", this._hitLimit = false;
            }
            put(e3, t3, i3) {
              this._hitLimit || (this._data += (0, s2.utf32ToString)(e3, t3, i3), this._data.length > n.PAYLOAD_LIMIT && (this._data = "", this._hitLimit = true));
            }
            unhook(e3) {
              let t3 = false;
              if (this._hitLimit) t3 = false;
              else if (e3 && (t3 = this._handler(this._data, this._params), t3 instanceof Promise)) return t3.then(((e4) => (this._params = a, this._data = "", this._hitLimit = false, e4)));
              return this._params = a, this._data = "", this._hitLimit = false, t3;
            }
          };
        }, 2015: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.EscapeSequenceParser = t2.VT500_TRANSITION_TABLE = t2.TransitionTable = void 0;
          const s2 = i2(844), r = i2(8742), n = i2(6242), o = i2(6351);
          class a {
            constructor(e3) {
              this.table = new Uint8Array(e3);
            }
            setDefault(e3, t3) {
              this.table.fill(e3 << 4 | t3);
            }
            add(e3, t3, i3, s3) {
              this.table[t3 << 8 | e3] = i3 << 4 | s3;
            }
            addMany(e3, t3, i3, s3) {
              for (let r2 = 0; r2 < e3.length; r2++) this.table[t3 << 8 | e3[r2]] = i3 << 4 | s3;
            }
          }
          t2.TransitionTable = a;
          const h = 160;
          t2.VT500_TRANSITION_TABLE = (function() {
            const e3 = new a(4095), t3 = Array.apply(null, Array(256)).map(((e4, t4) => t4)), i3 = (e4, i4) => t3.slice(e4, i4), s3 = i3(32, 127), r2 = i3(0, 24);
            r2.push(25), r2.push.apply(r2, i3(28, 32));
            const n2 = i3(0, 14);
            let o2;
            for (o2 in e3.setDefault(1, 0), e3.addMany(s3, 0, 2, 0), n2) e3.addMany([24, 26, 153, 154], o2, 3, 0), e3.addMany(i3(128, 144), o2, 3, 0), e3.addMany(i3(144, 152), o2, 3, 0), e3.add(156, o2, 0, 0), e3.add(27, o2, 11, 1), e3.add(157, o2, 4, 8), e3.addMany([152, 158, 159], o2, 0, 7), e3.add(155, o2, 11, 3), e3.add(144, o2, 11, 9);
            return e3.addMany(r2, 0, 3, 0), e3.addMany(r2, 1, 3, 1), e3.add(127, 1, 0, 1), e3.addMany(r2, 8, 0, 8), e3.addMany(r2, 3, 3, 3), e3.add(127, 3, 0, 3), e3.addMany(r2, 4, 3, 4), e3.add(127, 4, 0, 4), e3.addMany(r2, 6, 3, 6), e3.addMany(r2, 5, 3, 5), e3.add(127, 5, 0, 5), e3.addMany(r2, 2, 3, 2), e3.add(127, 2, 0, 2), e3.add(93, 1, 4, 8), e3.addMany(s3, 8, 5, 8), e3.add(127, 8, 5, 8), e3.addMany([156, 27, 24, 26, 7], 8, 6, 0), e3.addMany(i3(28, 32), 8, 0, 8), e3.addMany([88, 94, 95], 1, 0, 7), e3.addMany(s3, 7, 0, 7), e3.addMany(r2, 7, 0, 7), e3.add(156, 7, 0, 0), e3.add(127, 7, 0, 7), e3.add(91, 1, 11, 3), e3.addMany(i3(64, 127), 3, 7, 0), e3.addMany(i3(48, 60), 3, 8, 4), e3.addMany([60, 61, 62, 63], 3, 9, 4), e3.addMany(i3(48, 60), 4, 8, 4), e3.addMany(i3(64, 127), 4, 7, 0), e3.addMany([60, 61, 62, 63], 4, 0, 6), e3.addMany(i3(32, 64), 6, 0, 6), e3.add(127, 6, 0, 6), e3.addMany(i3(64, 127), 6, 0, 0), e3.addMany(i3(32, 48), 3, 9, 5), e3.addMany(i3(32, 48), 5, 9, 5), e3.addMany(i3(48, 64), 5, 0, 6), e3.addMany(i3(64, 127), 5, 7, 0), e3.addMany(i3(32, 48), 4, 9, 5), e3.addMany(i3(32, 48), 1, 9, 2), e3.addMany(i3(32, 48), 2, 9, 2), e3.addMany(i3(48, 127), 2, 10, 0), e3.addMany(i3(48, 80), 1, 10, 0), e3.addMany(i3(81, 88), 1, 10, 0), e3.addMany([89, 90, 92], 1, 10, 0), e3.addMany(i3(96, 127), 1, 10, 0), e3.add(80, 1, 11, 9), e3.addMany(r2, 9, 0, 9), e3.add(127, 9, 0, 9), e3.addMany(i3(28, 32), 9, 0, 9), e3.addMany(i3(32, 48), 9, 9, 12), e3.addMany(i3(48, 60), 9, 8, 10), e3.addMany([60, 61, 62, 63], 9, 9, 10), e3.addMany(r2, 11, 0, 11), e3.addMany(i3(32, 128), 11, 0, 11), e3.addMany(i3(28, 32), 11, 0, 11), e3.addMany(r2, 10, 0, 10), e3.add(127, 10, 0, 10), e3.addMany(i3(28, 32), 10, 0, 10), e3.addMany(i3(48, 60), 10, 8, 10), e3.addMany([60, 61, 62, 63], 10, 0, 11), e3.addMany(i3(32, 48), 10, 9, 12), e3.addMany(r2, 12, 0, 12), e3.add(127, 12, 0, 12), e3.addMany(i3(28, 32), 12, 0, 12), e3.addMany(i3(32, 48), 12, 9, 12), e3.addMany(i3(48, 64), 12, 0, 11), e3.addMany(i3(64, 127), 12, 12, 13), e3.addMany(i3(64, 127), 10, 12, 13), e3.addMany(i3(64, 127), 9, 12, 13), e3.addMany(r2, 13, 13, 13), e3.addMany(s3, 13, 13, 13), e3.add(127, 13, 0, 13), e3.addMany([27, 156, 24, 26], 13, 14, 0), e3.add(h, 0, 2, 0), e3.add(h, 8, 5, 8), e3.add(h, 6, 0, 6), e3.add(h, 11, 0, 11), e3.add(h, 13, 13, 13), e3;
          })();
          class c extends s2.Disposable {
            constructor(e3 = t2.VT500_TRANSITION_TABLE) {
              super(), this._transitions = e3, this._parseStack = { state: 0, handlers: [], handlerPos: 0, transition: 0, chunkPos: 0 }, this.initialState = 0, this.currentState = this.initialState, this._params = new r.Params(), this._params.addParam(0), this._collect = 0, this.precedingJoinState = 0, this._printHandlerFb = (e4, t3, i3) => {
              }, this._executeHandlerFb = (e4) => {
              }, this._csiHandlerFb = (e4, t3) => {
              }, this._escHandlerFb = (e4) => {
              }, this._errorHandlerFb = (e4) => e4, this._printHandler = this._printHandlerFb, this._executeHandlers = /* @__PURE__ */ Object.create(null), this._csiHandlers = /* @__PURE__ */ Object.create(null), this._escHandlers = /* @__PURE__ */ Object.create(null), this.register((0, s2.toDisposable)((() => {
                this._csiHandlers = /* @__PURE__ */ Object.create(null), this._executeHandlers = /* @__PURE__ */ Object.create(null), this._escHandlers = /* @__PURE__ */ Object.create(null);
              }))), this._oscParser = this.register(new n.OscParser()), this._dcsParser = this.register(new o.DcsParser()), this._errorHandler = this._errorHandlerFb, this.registerEscHandler({ final: "\\" }, (() => true));
            }
            _identifier(e3, t3 = [64, 126]) {
              let i3 = 0;
              if (e3.prefix) {
                if (e3.prefix.length > 1) throw new Error("only one byte as prefix supported");
                if (i3 = e3.prefix.charCodeAt(0), i3 && 60 > i3 || i3 > 63) throw new Error("prefix must be in range 0x3c .. 0x3f");
              }
              if (e3.intermediates) {
                if (e3.intermediates.length > 2) throw new Error("only two bytes as intermediates are supported");
                for (let t4 = 0; t4 < e3.intermediates.length; ++t4) {
                  const s4 = e3.intermediates.charCodeAt(t4);
                  if (32 > s4 || s4 > 47) throw new Error("intermediate must be in range 0x20 .. 0x2f");
                  i3 <<= 8, i3 |= s4;
                }
              }
              if (1 !== e3.final.length) throw new Error("final must be a single byte");
              const s3 = e3.final.charCodeAt(0);
              if (t3[0] > s3 || s3 > t3[1]) throw new Error(`final must be in range ${t3[0]} .. ${t3[1]}`);
              return i3 <<= 8, i3 |= s3, i3;
            }
            identToString(e3) {
              const t3 = [];
              for (; e3; ) t3.push(String.fromCharCode(255 & e3)), e3 >>= 8;
              return t3.reverse().join("");
            }
            setPrintHandler(e3) {
              this._printHandler = e3;
            }
            clearPrintHandler() {
              this._printHandler = this._printHandlerFb;
            }
            registerEscHandler(e3, t3) {
              const i3 = this._identifier(e3, [48, 126]);
              void 0 === this._escHandlers[i3] && (this._escHandlers[i3] = []);
              const s3 = this._escHandlers[i3];
              return s3.push(t3), { dispose: () => {
                const e4 = s3.indexOf(t3);
                -1 !== e4 && s3.splice(e4, 1);
              } };
            }
            clearEscHandler(e3) {
              this._escHandlers[this._identifier(e3, [48, 126])] && delete this._escHandlers[this._identifier(e3, [48, 126])];
            }
            setEscHandlerFallback(e3) {
              this._escHandlerFb = e3;
            }
            setExecuteHandler(e3, t3) {
              this._executeHandlers[e3.charCodeAt(0)] = t3;
            }
            clearExecuteHandler(e3) {
              this._executeHandlers[e3.charCodeAt(0)] && delete this._executeHandlers[e3.charCodeAt(0)];
            }
            setExecuteHandlerFallback(e3) {
              this._executeHandlerFb = e3;
            }
            registerCsiHandler(e3, t3) {
              const i3 = this._identifier(e3);
              void 0 === this._csiHandlers[i3] && (this._csiHandlers[i3] = []);
              const s3 = this._csiHandlers[i3];
              return s3.push(t3), { dispose: () => {
                const e4 = s3.indexOf(t3);
                -1 !== e4 && s3.splice(e4, 1);
              } };
            }
            clearCsiHandler(e3) {
              this._csiHandlers[this._identifier(e3)] && delete this._csiHandlers[this._identifier(e3)];
            }
            setCsiHandlerFallback(e3) {
              this._csiHandlerFb = e3;
            }
            registerDcsHandler(e3, t3) {
              return this._dcsParser.registerHandler(this._identifier(e3), t3);
            }
            clearDcsHandler(e3) {
              this._dcsParser.clearHandler(this._identifier(e3));
            }
            setDcsHandlerFallback(e3) {
              this._dcsParser.setHandlerFallback(e3);
            }
            registerOscHandler(e3, t3) {
              return this._oscParser.registerHandler(e3, t3);
            }
            clearOscHandler(e3) {
              this._oscParser.clearHandler(e3);
            }
            setOscHandlerFallback(e3) {
              this._oscParser.setHandlerFallback(e3);
            }
            setErrorHandler(e3) {
              this._errorHandler = e3;
            }
            clearErrorHandler() {
              this._errorHandler = this._errorHandlerFb;
            }
            reset() {
              this.currentState = this.initialState, this._oscParser.reset(), this._dcsParser.reset(), this._params.reset(), this._params.addParam(0), this._collect = 0, this.precedingJoinState = 0, 0 !== this._parseStack.state && (this._parseStack.state = 2, this._parseStack.handlers = []);
            }
            _preserveStack(e3, t3, i3, s3, r2) {
              this._parseStack.state = e3, this._parseStack.handlers = t3, this._parseStack.handlerPos = i3, this._parseStack.transition = s3, this._parseStack.chunkPos = r2;
            }
            parse(e3, t3, i3) {
              let s3, r2 = 0, n2 = 0, o2 = 0;
              if (this._parseStack.state) if (2 === this._parseStack.state) this._parseStack.state = 0, o2 = this._parseStack.chunkPos + 1;
              else {
                if (void 0 === i3 || 1 === this._parseStack.state) throw this._parseStack.state = 1, new Error("improper continuation due to previous async handler, giving up parsing");
                const t4 = this._parseStack.handlers;
                let n3 = this._parseStack.handlerPos - 1;
                switch (this._parseStack.state) {
                  case 3:
                    if (false === i3 && n3 > -1) {
                      for (; n3 >= 0 && (s3 = t4[n3](this._params), true !== s3); n3--) if (s3 instanceof Promise) return this._parseStack.handlerPos = n3, s3;
                    }
                    this._parseStack.handlers = [];
                    break;
                  case 4:
                    if (false === i3 && n3 > -1) {
                      for (; n3 >= 0 && (s3 = t4[n3](), true !== s3); n3--) if (s3 instanceof Promise) return this._parseStack.handlerPos = n3, s3;
                    }
                    this._parseStack.handlers = [];
                    break;
                  case 6:
                    if (r2 = e3[this._parseStack.chunkPos], s3 = this._dcsParser.unhook(24 !== r2 && 26 !== r2, i3), s3) return s3;
                    27 === r2 && (this._parseStack.transition |= 1), this._params.reset(), this._params.addParam(0), this._collect = 0;
                    break;
                  case 5:
                    if (r2 = e3[this._parseStack.chunkPos], s3 = this._oscParser.end(24 !== r2 && 26 !== r2, i3), s3) return s3;
                    27 === r2 && (this._parseStack.transition |= 1), this._params.reset(), this._params.addParam(0), this._collect = 0;
                }
                this._parseStack.state = 0, o2 = this._parseStack.chunkPos + 1, this.precedingJoinState = 0, this.currentState = 15 & this._parseStack.transition;
              }
              for (let i4 = o2; i4 < t3; ++i4) {
                switch (r2 = e3[i4], n2 = this._transitions.table[this.currentState << 8 | (r2 < 160 ? r2 : h)], n2 >> 4) {
                  case 2:
                    for (let s4 = i4 + 1; ; ++s4) {
                      if (s4 >= t3 || (r2 = e3[s4]) < 32 || r2 > 126 && r2 < h) {
                        this._printHandler(e3, i4, s4), i4 = s4 - 1;
                        break;
                      }
                      if (++s4 >= t3 || (r2 = e3[s4]) < 32 || r2 > 126 && r2 < h) {
                        this._printHandler(e3, i4, s4), i4 = s4 - 1;
                        break;
                      }
                      if (++s4 >= t3 || (r2 = e3[s4]) < 32 || r2 > 126 && r2 < h) {
                        this._printHandler(e3, i4, s4), i4 = s4 - 1;
                        break;
                      }
                      if (++s4 >= t3 || (r2 = e3[s4]) < 32 || r2 > 126 && r2 < h) {
                        this._printHandler(e3, i4, s4), i4 = s4 - 1;
                        break;
                      }
                    }
                    break;
                  case 3:
                    this._executeHandlers[r2] ? this._executeHandlers[r2]() : this._executeHandlerFb(r2), this.precedingJoinState = 0;
                    break;
                  case 0:
                    break;
                  case 1:
                    if (this._errorHandler({ position: i4, code: r2, currentState: this.currentState, collect: this._collect, params: this._params, abort: false }).abort) return;
                    break;
                  case 7:
                    const o3 = this._csiHandlers[this._collect << 8 | r2];
                    let a2 = o3 ? o3.length - 1 : -1;
                    for (; a2 >= 0 && (s3 = o3[a2](this._params), true !== s3); a2--) if (s3 instanceof Promise) return this._preserveStack(3, o3, a2, n2, i4), s3;
                    a2 < 0 && this._csiHandlerFb(this._collect << 8 | r2, this._params), this.precedingJoinState = 0;
                    break;
                  case 8:
                    do {
                      switch (r2) {
                        case 59:
                          this._params.addParam(0);
                          break;
                        case 58:
                          this._params.addSubParam(-1);
                          break;
                        default:
                          this._params.addDigit(r2 - 48);
                      }
                    } while (++i4 < t3 && (r2 = e3[i4]) > 47 && r2 < 60);
                    i4--;
                    break;
                  case 9:
                    this._collect <<= 8, this._collect |= r2;
                    break;
                  case 10:
                    const c2 = this._escHandlers[this._collect << 8 | r2];
                    let l = c2 ? c2.length - 1 : -1;
                    for (; l >= 0 && (s3 = c2[l](), true !== s3); l--) if (s3 instanceof Promise) return this._preserveStack(4, c2, l, n2, i4), s3;
                    l < 0 && this._escHandlerFb(this._collect << 8 | r2), this.precedingJoinState = 0;
                    break;
                  case 11:
                    this._params.reset(), this._params.addParam(0), this._collect = 0;
                    break;
                  case 12:
                    this._dcsParser.hook(this._collect << 8 | r2, this._params);
                    break;
                  case 13:
                    for (let s4 = i4 + 1; ; ++s4) if (s4 >= t3 || 24 === (r2 = e3[s4]) || 26 === r2 || 27 === r2 || r2 > 127 && r2 < h) {
                      this._dcsParser.put(e3, i4, s4), i4 = s4 - 1;
                      break;
                    }
                    break;
                  case 14:
                    if (s3 = this._dcsParser.unhook(24 !== r2 && 26 !== r2), s3) return this._preserveStack(6, [], 0, n2, i4), s3;
                    27 === r2 && (n2 |= 1), this._params.reset(), this._params.addParam(0), this._collect = 0, this.precedingJoinState = 0;
                    break;
                  case 4:
                    this._oscParser.start();
                    break;
                  case 5:
                    for (let s4 = i4 + 1; ; s4++) if (s4 >= t3 || (r2 = e3[s4]) < 32 || r2 > 127 && r2 < h) {
                      this._oscParser.put(e3, i4, s4), i4 = s4 - 1;
                      break;
                    }
                    break;
                  case 6:
                    if (s3 = this._oscParser.end(24 !== r2 && 26 !== r2), s3) return this._preserveStack(5, [], 0, n2, i4), s3;
                    27 === r2 && (n2 |= 1), this._params.reset(), this._params.addParam(0), this._collect = 0, this.precedingJoinState = 0;
                }
                this.currentState = 15 & n2;
              }
            }
          }
          t2.EscapeSequenceParser = c;
        }, 6242: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.OscHandler = t2.OscParser = void 0;
          const s2 = i2(5770), r = i2(482), n = [];
          t2.OscParser = class {
            constructor() {
              this._state = 0, this._active = n, this._id = -1, this._handlers = /* @__PURE__ */ Object.create(null), this._handlerFb = () => {
              }, this._stack = { paused: false, loopPosition: 0, fallThrough: false };
            }
            registerHandler(e3, t3) {
              void 0 === this._handlers[e3] && (this._handlers[e3] = []);
              const i3 = this._handlers[e3];
              return i3.push(t3), { dispose: () => {
                const e4 = i3.indexOf(t3);
                -1 !== e4 && i3.splice(e4, 1);
              } };
            }
            clearHandler(e3) {
              this._handlers[e3] && delete this._handlers[e3];
            }
            setHandlerFallback(e3) {
              this._handlerFb = e3;
            }
            dispose() {
              this._handlers = /* @__PURE__ */ Object.create(null), this._handlerFb = () => {
              }, this._active = n;
            }
            reset() {
              if (2 === this._state) for (let e3 = this._stack.paused ? this._stack.loopPosition - 1 : this._active.length - 1; e3 >= 0; --e3) this._active[e3].end(false);
              this._stack.paused = false, this._active = n, this._id = -1, this._state = 0;
            }
            _start() {
              if (this._active = this._handlers[this._id] || n, this._active.length) for (let e3 = this._active.length - 1; e3 >= 0; e3--) this._active[e3].start();
              else this._handlerFb(this._id, "START");
            }
            _put(e3, t3, i3) {
              if (this._active.length) for (let s3 = this._active.length - 1; s3 >= 0; s3--) this._active[s3].put(e3, t3, i3);
              else this._handlerFb(this._id, "PUT", (0, r.utf32ToString)(e3, t3, i3));
            }
            start() {
              this.reset(), this._state = 1;
            }
            put(e3, t3, i3) {
              if (3 !== this._state) {
                if (1 === this._state) for (; t3 < i3; ) {
                  const i4 = e3[t3++];
                  if (59 === i4) {
                    this._state = 2, this._start();
                    break;
                  }
                  if (i4 < 48 || 57 < i4) return void (this._state = 3);
                  -1 === this._id && (this._id = 0), this._id = 10 * this._id + i4 - 48;
                }
                2 === this._state && i3 - t3 > 0 && this._put(e3, t3, i3);
              }
            }
            end(e3, t3 = true) {
              if (0 !== this._state) {
                if (3 !== this._state) if (1 === this._state && this._start(), this._active.length) {
                  let i3 = false, s3 = this._active.length - 1, r2 = false;
                  if (this._stack.paused && (s3 = this._stack.loopPosition - 1, i3 = t3, r2 = this._stack.fallThrough, this._stack.paused = false), !r2 && false === i3) {
                    for (; s3 >= 0 && (i3 = this._active[s3].end(e3), true !== i3); s3--) if (i3 instanceof Promise) return this._stack.paused = true, this._stack.loopPosition = s3, this._stack.fallThrough = false, i3;
                    s3--;
                  }
                  for (; s3 >= 0; s3--) if (i3 = this._active[s3].end(false), i3 instanceof Promise) return this._stack.paused = true, this._stack.loopPosition = s3, this._stack.fallThrough = true, i3;
                } else this._handlerFb(this._id, "END", e3);
                this._active = n, this._id = -1, this._state = 0;
              }
            }
          }, t2.OscHandler = class {
            constructor(e3) {
              this._handler = e3, this._data = "", this._hitLimit = false;
            }
            start() {
              this._data = "", this._hitLimit = false;
            }
            put(e3, t3, i3) {
              this._hitLimit || (this._data += (0, r.utf32ToString)(e3, t3, i3), this._data.length > s2.PAYLOAD_LIMIT && (this._data = "", this._hitLimit = true));
            }
            end(e3) {
              let t3 = false;
              if (this._hitLimit) t3 = false;
              else if (e3 && (t3 = this._handler(this._data), t3 instanceof Promise)) return t3.then(((e4) => (this._data = "", this._hitLimit = false, e4)));
              return this._data = "", this._hitLimit = false, t3;
            }
          };
        }, 8742: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.Params = void 0;
          const i2 = 2147483647;
          class s2 {
            static fromArray(e3) {
              const t3 = new s2();
              if (!e3.length) return t3;
              for (let i3 = Array.isArray(e3[0]) ? 1 : 0; i3 < e3.length; ++i3) {
                const s3 = e3[i3];
                if (Array.isArray(s3)) for (let e4 = 0; e4 < s3.length; ++e4) t3.addSubParam(s3[e4]);
                else t3.addParam(s3);
              }
              return t3;
            }
            constructor(e3 = 32, t3 = 32) {
              if (this.maxLength = e3, this.maxSubParamsLength = t3, t3 > 256) throw new Error("maxSubParamsLength must not be greater than 256");
              this.params = new Int32Array(e3), this.length = 0, this._subParams = new Int32Array(t3), this._subParamsLength = 0, this._subParamsIdx = new Uint16Array(e3), this._rejectDigits = false, this._rejectSubDigits = false, this._digitIsSub = false;
            }
            clone() {
              const e3 = new s2(this.maxLength, this.maxSubParamsLength);
              return e3.params.set(this.params), e3.length = this.length, e3._subParams.set(this._subParams), e3._subParamsLength = this._subParamsLength, e3._subParamsIdx.set(this._subParamsIdx), e3._rejectDigits = this._rejectDigits, e3._rejectSubDigits = this._rejectSubDigits, e3._digitIsSub = this._digitIsSub, e3;
            }
            toArray() {
              const e3 = [];
              for (let t3 = 0; t3 < this.length; ++t3) {
                e3.push(this.params[t3]);
                const i3 = this._subParamsIdx[t3] >> 8, s3 = 255 & this._subParamsIdx[t3];
                s3 - i3 > 0 && e3.push(Array.prototype.slice.call(this._subParams, i3, s3));
              }
              return e3;
            }
            reset() {
              this.length = 0, this._subParamsLength = 0, this._rejectDigits = false, this._rejectSubDigits = false, this._digitIsSub = false;
            }
            addParam(e3) {
              if (this._digitIsSub = false, this.length >= this.maxLength) this._rejectDigits = true;
              else {
                if (e3 < -1) throw new Error("values lesser than -1 are not allowed");
                this._subParamsIdx[this.length] = this._subParamsLength << 8 | this._subParamsLength, this.params[this.length++] = e3 > i2 ? i2 : e3;
              }
            }
            addSubParam(e3) {
              if (this._digitIsSub = true, this.length) if (this._rejectDigits || this._subParamsLength >= this.maxSubParamsLength) this._rejectSubDigits = true;
              else {
                if (e3 < -1) throw new Error("values lesser than -1 are not allowed");
                this._subParams[this._subParamsLength++] = e3 > i2 ? i2 : e3, this._subParamsIdx[this.length - 1]++;
              }
            }
            hasSubParams(e3) {
              return (255 & this._subParamsIdx[e3]) - (this._subParamsIdx[e3] >> 8) > 0;
            }
            getSubParams(e3) {
              const t3 = this._subParamsIdx[e3] >> 8, i3 = 255 & this._subParamsIdx[e3];
              return i3 - t3 > 0 ? this._subParams.subarray(t3, i3) : null;
            }
            getSubParamsAll() {
              const e3 = {};
              for (let t3 = 0; t3 < this.length; ++t3) {
                const i3 = this._subParamsIdx[t3] >> 8, s3 = 255 & this._subParamsIdx[t3];
                s3 - i3 > 0 && (e3[t3] = this._subParams.slice(i3, s3));
              }
              return e3;
            }
            addDigit(e3) {
              let t3;
              if (this._rejectDigits || !(t3 = this._digitIsSub ? this._subParamsLength : this.length) || this._digitIsSub && this._rejectSubDigits) return;
              const s3 = this._digitIsSub ? this._subParams : this.params, r = s3[t3 - 1];
              s3[t3 - 1] = ~r ? Math.min(10 * r + e3, i2) : e3;
            }
          }
          t2.Params = s2;
        }, 5741: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.AddonManager = void 0, t2.AddonManager = class {
            constructor() {
              this._addons = [];
            }
            dispose() {
              for (let e3 = this._addons.length - 1; e3 >= 0; e3--) this._addons[e3].instance.dispose();
            }
            loadAddon(e3, t3) {
              const i2 = { instance: t3, dispose: t3.dispose, isDisposed: false };
              this._addons.push(i2), t3.dispose = () => this._wrappedAddonDispose(i2), t3.activate(e3);
            }
            _wrappedAddonDispose(e3) {
              if (e3.isDisposed) return;
              let t3 = -1;
              for (let i2 = 0; i2 < this._addons.length; i2++) if (this._addons[i2] === e3) {
                t3 = i2;
                break;
              }
              if (-1 === t3) throw new Error("Could not dispose an addon that has not been loaded");
              e3.isDisposed = true, e3.dispose.apply(e3.instance), this._addons.splice(t3, 1);
            }
          };
        }, 8771: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.BufferApiView = void 0;
          const s2 = i2(3785), r = i2(511);
          t2.BufferApiView = class {
            constructor(e3, t3) {
              this._buffer = e3, this.type = t3;
            }
            init(e3) {
              return this._buffer = e3, this;
            }
            get cursorY() {
              return this._buffer.y;
            }
            get cursorX() {
              return this._buffer.x;
            }
            get viewportY() {
              return this._buffer.ydisp;
            }
            get baseY() {
              return this._buffer.ybase;
            }
            get length() {
              return this._buffer.lines.length;
            }
            getLine(e3) {
              const t3 = this._buffer.lines.get(e3);
              if (t3) return new s2.BufferLineApiView(t3);
            }
            getNullCell() {
              return new r.CellData();
            }
          };
        }, 3785: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.BufferLineApiView = void 0;
          const s2 = i2(511);
          t2.BufferLineApiView = class {
            constructor(e3) {
              this._line = e3;
            }
            get isWrapped() {
              return this._line.isWrapped;
            }
            get length() {
              return this._line.length;
            }
            getCell(e3, t3) {
              if (!(e3 < 0 || e3 >= this._line.length)) return t3 ? (this._line.loadCell(e3, t3), t3) : this._line.loadCell(e3, new s2.CellData());
            }
            translateToString(e3, t3, i3) {
              return this._line.translateToString(e3, t3, i3);
            }
          };
        }, 8285: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.BufferNamespaceApi = void 0;
          const s2 = i2(8771), r = i2(8460), n = i2(844);
          class o extends n.Disposable {
            constructor(e3) {
              super(), this._core = e3, this._onBufferChange = this.register(new r.EventEmitter()), this.onBufferChange = this._onBufferChange.event, this._normal = new s2.BufferApiView(this._core.buffers.normal, "normal"), this._alternate = new s2.BufferApiView(this._core.buffers.alt, "alternate"), this._core.buffers.onBufferActivate((() => this._onBufferChange.fire(this.active)));
            }
            get active() {
              if (this._core.buffers.active === this._core.buffers.normal) return this.normal;
              if (this._core.buffers.active === this._core.buffers.alt) return this.alternate;
              throw new Error("Active buffer is neither normal nor alternate");
            }
            get normal() {
              return this._normal.init(this._core.buffers.normal);
            }
            get alternate() {
              return this._alternate.init(this._core.buffers.alt);
            }
          }
          t2.BufferNamespaceApi = o;
        }, 7975: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.ParserApi = void 0, t2.ParserApi = class {
            constructor(e3) {
              this._core = e3;
            }
            registerCsiHandler(e3, t3) {
              return this._core.registerCsiHandler(e3, ((e4) => t3(e4.toArray())));
            }
            addCsiHandler(e3, t3) {
              return this.registerCsiHandler(e3, t3);
            }
            registerDcsHandler(e3, t3) {
              return this._core.registerDcsHandler(e3, ((e4, i2) => t3(e4, i2.toArray())));
            }
            addDcsHandler(e3, t3) {
              return this.registerDcsHandler(e3, t3);
            }
            registerEscHandler(e3, t3) {
              return this._core.registerEscHandler(e3, t3);
            }
            addEscHandler(e3, t3) {
              return this.registerEscHandler(e3, t3);
            }
            registerOscHandler(e3, t3) {
              return this._core.registerOscHandler(e3, t3);
            }
            addOscHandler(e3, t3) {
              return this.registerOscHandler(e3, t3);
            }
          };
        }, 7090: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.UnicodeApi = void 0, t2.UnicodeApi = class {
            constructor(e3) {
              this._core = e3;
            }
            register(e3) {
              this._core.unicodeService.register(e3);
            }
            get versions() {
              return this._core.unicodeService.versions;
            }
            get activeVersion() {
              return this._core.unicodeService.activeVersion;
            }
            set activeVersion(e3) {
              this._core.unicodeService.activeVersion = e3;
            }
          };
        }, 744: function(e2, t2, i2) {
          var s2 = this && this.__decorate || function(e3, t3, i3, s3) {
            var r2, n2 = arguments.length, o2 = n2 < 3 ? t3 : null === s3 ? s3 = Object.getOwnPropertyDescriptor(t3, i3) : s3;
            if ("object" == typeof Reflect && "function" == typeof Reflect.decorate) o2 = Reflect.decorate(e3, t3, i3, s3);
            else for (var a2 = e3.length - 1; a2 >= 0; a2--) (r2 = e3[a2]) && (o2 = (n2 < 3 ? r2(o2) : n2 > 3 ? r2(t3, i3, o2) : r2(t3, i3)) || o2);
            return n2 > 3 && o2 && Object.defineProperty(t3, i3, o2), o2;
          }, r = this && this.__param || function(e3, t3) {
            return function(i3, s3) {
              t3(i3, s3, e3);
            };
          };
          Object.defineProperty(t2, "__esModule", { value: true }), t2.BufferService = t2.MINIMUM_ROWS = t2.MINIMUM_COLS = void 0;
          const n = i2(8460), o = i2(844), a = i2(5295), h = i2(2585);
          t2.MINIMUM_COLS = 2, t2.MINIMUM_ROWS = 1;
          let c = t2.BufferService = class extends o.Disposable {
            get buffer() {
              return this.buffers.active;
            }
            constructor(e3) {
              super(), this.isUserScrolling = false, this._onResize = this.register(new n.EventEmitter()), this.onResize = this._onResize.event, this._onScroll = this.register(new n.EventEmitter()), this.onScroll = this._onScroll.event, this.cols = Math.max(e3.rawOptions.cols || 0, t2.MINIMUM_COLS), this.rows = Math.max(e3.rawOptions.rows || 0, t2.MINIMUM_ROWS), this.buffers = this.register(new a.BufferSet(e3, this));
            }
            resize(e3, t3) {
              this.cols = e3, this.rows = t3, this.buffers.resize(e3, t3), this._onResize.fire({ cols: e3, rows: t3 });
            }
            reset() {
              this.buffers.reset(), this.isUserScrolling = false;
            }
            scroll(e3, t3 = false) {
              const i3 = this.buffer;
              let s3;
              s3 = this._cachedBlankLine, s3 && s3.length === this.cols && s3.getFg(0) === e3.fg && s3.getBg(0) === e3.bg || (s3 = i3.getBlankLine(e3, t3), this._cachedBlankLine = s3), s3.isWrapped = t3;
              const r2 = i3.ybase + i3.scrollTop, n2 = i3.ybase + i3.scrollBottom;
              if (0 === i3.scrollTop) {
                const e4 = i3.lines.isFull;
                n2 === i3.lines.length - 1 ? e4 ? i3.lines.recycle().copyFrom(s3) : i3.lines.push(s3.clone()) : i3.lines.splice(n2 + 1, 0, s3.clone()), e4 ? this.isUserScrolling && (i3.ydisp = Math.max(i3.ydisp - 1, 0)) : (i3.ybase++, this.isUserScrolling || i3.ydisp++);
              } else {
                const e4 = n2 - r2 + 1;
                i3.lines.shiftElements(r2 + 1, e4 - 1, -1), i3.lines.set(n2, s3.clone());
              }
              this.isUserScrolling || (i3.ydisp = i3.ybase), this._onScroll.fire(i3.ydisp);
            }
            scrollLines(e3, t3, i3) {
              const s3 = this.buffer;
              if (e3 < 0) {
                if (0 === s3.ydisp) return;
                this.isUserScrolling = true;
              } else e3 + s3.ydisp >= s3.ybase && (this.isUserScrolling = false);
              const r2 = s3.ydisp;
              s3.ydisp = Math.max(Math.min(s3.ydisp + e3, s3.ybase), 0), r2 !== s3.ydisp && (t3 || this._onScroll.fire(s3.ydisp));
            }
          };
          t2.BufferService = c = s2([r(0, h.IOptionsService)], c);
        }, 7994: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.CharsetService = void 0, t2.CharsetService = class {
            constructor() {
              this.glevel = 0, this._charsets = [];
            }
            reset() {
              this.charset = void 0, this._charsets = [], this.glevel = 0;
            }
            setgLevel(e3) {
              this.glevel = e3, this.charset = this._charsets[e3];
            }
            setgCharset(e3, t3) {
              this._charsets[e3] = t3, this.glevel === e3 && (this.charset = t3);
            }
          };
        }, 1753: function(e2, t2, i2) {
          var s2 = this && this.__decorate || function(e3, t3, i3, s3) {
            var r2, n2 = arguments.length, o2 = n2 < 3 ? t3 : null === s3 ? s3 = Object.getOwnPropertyDescriptor(t3, i3) : s3;
            if ("object" == typeof Reflect && "function" == typeof Reflect.decorate) o2 = Reflect.decorate(e3, t3, i3, s3);
            else for (var a2 = e3.length - 1; a2 >= 0; a2--) (r2 = e3[a2]) && (o2 = (n2 < 3 ? r2(o2) : n2 > 3 ? r2(t3, i3, o2) : r2(t3, i3)) || o2);
            return n2 > 3 && o2 && Object.defineProperty(t3, i3, o2), o2;
          }, r = this && this.__param || function(e3, t3) {
            return function(i3, s3) {
              t3(i3, s3, e3);
            };
          };
          Object.defineProperty(t2, "__esModule", { value: true }), t2.CoreMouseService = void 0;
          const n = i2(2585), o = i2(8460), a = i2(844), h = { NONE: { events: 0, restrict: () => false }, X10: { events: 1, restrict: (e3) => 4 !== e3.button && 1 === e3.action && (e3.ctrl = false, e3.alt = false, e3.shift = false, true) }, VT200: { events: 19, restrict: (e3) => 32 !== e3.action }, DRAG: { events: 23, restrict: (e3) => 32 !== e3.action || 3 !== e3.button }, ANY: { events: 31, restrict: (e3) => true } };
          function c(e3, t3) {
            let i3 = (e3.ctrl ? 16 : 0) | (e3.shift ? 4 : 0) | (e3.alt ? 8 : 0);
            return 4 === e3.button ? (i3 |= 64, i3 |= e3.action) : (i3 |= 3 & e3.button, 4 & e3.button && (i3 |= 64), 8 & e3.button && (i3 |= 128), 32 === e3.action ? i3 |= 32 : 0 !== e3.action || t3 || (i3 |= 3)), i3;
          }
          const l = String.fromCharCode, d = { DEFAULT: (e3) => {
            const t3 = [c(e3, false) + 32, e3.col + 32, e3.row + 32];
            return t3[0] > 255 || t3[1] > 255 || t3[2] > 255 ? "" : `\x1B[M${l(t3[0])}${l(t3[1])}${l(t3[2])}`;
          }, SGR: (e3) => {
            const t3 = 0 === e3.action && 4 !== e3.button ? "m" : "M";
            return `\x1B[<${c(e3, true)};${e3.col};${e3.row}${t3}`;
          }, SGR_PIXELS: (e3) => {
            const t3 = 0 === e3.action && 4 !== e3.button ? "m" : "M";
            return `\x1B[<${c(e3, true)};${e3.x};${e3.y}${t3}`;
          } };
          let _ = t2.CoreMouseService = class extends a.Disposable {
            constructor(e3, t3) {
              super(), this._bufferService = e3, this._coreService = t3, this._protocols = {}, this._encodings = {}, this._activeProtocol = "", this._activeEncoding = "", this._lastEvent = null, this._onProtocolChange = this.register(new o.EventEmitter()), this.onProtocolChange = this._onProtocolChange.event;
              for (const e4 of Object.keys(h)) this.addProtocol(e4, h[e4]);
              for (const e4 of Object.keys(d)) this.addEncoding(e4, d[e4]);
              this.reset();
            }
            addProtocol(e3, t3) {
              this._protocols[e3] = t3;
            }
            addEncoding(e3, t3) {
              this._encodings[e3] = t3;
            }
            get activeProtocol() {
              return this._activeProtocol;
            }
            get areMouseEventsActive() {
              return 0 !== this._protocols[this._activeProtocol].events;
            }
            set activeProtocol(e3) {
              if (!this._protocols[e3]) throw new Error(`unknown protocol "${e3}"`);
              this._activeProtocol = e3, this._onProtocolChange.fire(this._protocols[e3].events);
            }
            get activeEncoding() {
              return this._activeEncoding;
            }
            set activeEncoding(e3) {
              if (!this._encodings[e3]) throw new Error(`unknown encoding "${e3}"`);
              this._activeEncoding = e3;
            }
            reset() {
              this.activeProtocol = "NONE", this.activeEncoding = "DEFAULT", this._lastEvent = null;
            }
            triggerMouseEvent(e3) {
              if (e3.col < 0 || e3.col >= this._bufferService.cols || e3.row < 0 || e3.row >= this._bufferService.rows) return false;
              if (4 === e3.button && 32 === e3.action) return false;
              if (3 === e3.button && 32 !== e3.action) return false;
              if (4 !== e3.button && (2 === e3.action || 3 === e3.action)) return false;
              if (e3.col++, e3.row++, 32 === e3.action && this._lastEvent && this._equalEvents(this._lastEvent, e3, "SGR_PIXELS" === this._activeEncoding)) return false;
              if (!this._protocols[this._activeProtocol].restrict(e3)) return false;
              const t3 = this._encodings[this._activeEncoding](e3);
              return t3 && ("DEFAULT" === this._activeEncoding ? this._coreService.triggerBinaryEvent(t3) : this._coreService.triggerDataEvent(t3, true)), this._lastEvent = e3, true;
            }
            explainEvents(e3) {
              return { down: !!(1 & e3), up: !!(2 & e3), drag: !!(4 & e3), move: !!(8 & e3), wheel: !!(16 & e3) };
            }
            _equalEvents(e3, t3, i3) {
              if (i3) {
                if (e3.x !== t3.x) return false;
                if (e3.y !== t3.y) return false;
              } else {
                if (e3.col !== t3.col) return false;
                if (e3.row !== t3.row) return false;
              }
              return e3.button === t3.button && e3.action === t3.action && e3.ctrl === t3.ctrl && e3.alt === t3.alt && e3.shift === t3.shift;
            }
          };
          t2.CoreMouseService = _ = s2([r(0, n.IBufferService), r(1, n.ICoreService)], _);
        }, 6975: function(e2, t2, i2) {
          var s2 = this && this.__decorate || function(e3, t3, i3, s3) {
            var r2, n2 = arguments.length, o2 = n2 < 3 ? t3 : null === s3 ? s3 = Object.getOwnPropertyDescriptor(t3, i3) : s3;
            if ("object" == typeof Reflect && "function" == typeof Reflect.decorate) o2 = Reflect.decorate(e3, t3, i3, s3);
            else for (var a2 = e3.length - 1; a2 >= 0; a2--) (r2 = e3[a2]) && (o2 = (n2 < 3 ? r2(o2) : n2 > 3 ? r2(t3, i3, o2) : r2(t3, i3)) || o2);
            return n2 > 3 && o2 && Object.defineProperty(t3, i3, o2), o2;
          }, r = this && this.__param || function(e3, t3) {
            return function(i3, s3) {
              t3(i3, s3, e3);
            };
          };
          Object.defineProperty(t2, "__esModule", { value: true }), t2.CoreService = void 0;
          const n = i2(1439), o = i2(8460), a = i2(844), h = i2(2585), c = Object.freeze({ insertMode: false }), l = Object.freeze({ applicationCursorKeys: false, applicationKeypad: false, bracketedPasteMode: false, origin: false, reverseWraparound: false, sendFocus: false, wraparound: true });
          let d = t2.CoreService = class extends a.Disposable {
            constructor(e3, t3, i3) {
              super(), this._bufferService = e3, this._logService = t3, this._optionsService = i3, this.isCursorInitialized = false, this.isCursorHidden = false, this._onData = this.register(new o.EventEmitter()), this.onData = this._onData.event, this._onUserInput = this.register(new o.EventEmitter()), this.onUserInput = this._onUserInput.event, this._onBinary = this.register(new o.EventEmitter()), this.onBinary = this._onBinary.event, this._onRequestScrollToBottom = this.register(new o.EventEmitter()), this.onRequestScrollToBottom = this._onRequestScrollToBottom.event, this.modes = (0, n.clone)(c), this.decPrivateModes = (0, n.clone)(l);
            }
            reset() {
              this.modes = (0, n.clone)(c), this.decPrivateModes = (0, n.clone)(l);
            }
            triggerDataEvent(e3, t3 = false) {
              if (this._optionsService.rawOptions.disableStdin) return;
              const i3 = this._bufferService.buffer;
              t3 && this._optionsService.rawOptions.scrollOnUserInput && i3.ybase !== i3.ydisp && this._onRequestScrollToBottom.fire(), t3 && this._onUserInput.fire(), this._logService.debug(`sending data "${e3}"`, (() => e3.split("").map(((e4) => e4.charCodeAt(0))))), this._onData.fire(e3);
            }
            triggerBinaryEvent(e3) {
              this._optionsService.rawOptions.disableStdin || (this._logService.debug(`sending binary "${e3}"`, (() => e3.split("").map(((e4) => e4.charCodeAt(0))))), this._onBinary.fire(e3));
            }
          };
          t2.CoreService = d = s2([r(0, h.IBufferService), r(1, h.ILogService), r(2, h.IOptionsService)], d);
        }, 9074: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.DecorationService = void 0;
          const s2 = i2(8055), r = i2(8460), n = i2(844), o = i2(6106);
          let a = 0, h = 0;
          class c extends n.Disposable {
            get decorations() {
              return this._decorations.values();
            }
            constructor() {
              super(), this._decorations = new o.SortedList(((e3) => e3?.marker.line)), this._onDecorationRegistered = this.register(new r.EventEmitter()), this.onDecorationRegistered = this._onDecorationRegistered.event, this._onDecorationRemoved = this.register(new r.EventEmitter()), this.onDecorationRemoved = this._onDecorationRemoved.event, this.register((0, n.toDisposable)((() => this.reset())));
            }
            registerDecoration(e3) {
              if (e3.marker.isDisposed) return;
              const t3 = new l(e3);
              if (t3) {
                const e4 = t3.marker.onDispose((() => t3.dispose()));
                t3.onDispose((() => {
                  t3 && (this._decorations.delete(t3) && this._onDecorationRemoved.fire(t3), e4.dispose());
                })), this._decorations.insert(t3), this._onDecorationRegistered.fire(t3);
              }
              return t3;
            }
            reset() {
              for (const e3 of this._decorations.values()) e3.dispose();
              this._decorations.clear();
            }
            *getDecorationsAtCell(e3, t3, i3) {
              let s3 = 0, r2 = 0;
              for (const n2 of this._decorations.getKeyIterator(t3)) s3 = n2.options.x ?? 0, r2 = s3 + (n2.options.width ?? 1), e3 >= s3 && e3 < r2 && (!i3 || (n2.options.layer ?? "bottom") === i3) && (yield n2);
            }
            forEachDecorationAtCell(e3, t3, i3, s3) {
              this._decorations.forEachByKey(t3, ((t4) => {
                a = t4.options.x ?? 0, h = a + (t4.options.width ?? 1), e3 >= a && e3 < h && (!i3 || (t4.options.layer ?? "bottom") === i3) && s3(t4);
              }));
            }
          }
          t2.DecorationService = c;
          class l extends n.Disposable {
            get isDisposed() {
              return this._isDisposed;
            }
            get backgroundColorRGB() {
              return null === this._cachedBg && (this.options.backgroundColor ? this._cachedBg = s2.css.toColor(this.options.backgroundColor) : this._cachedBg = void 0), this._cachedBg;
            }
            get foregroundColorRGB() {
              return null === this._cachedFg && (this.options.foregroundColor ? this._cachedFg = s2.css.toColor(this.options.foregroundColor) : this._cachedFg = void 0), this._cachedFg;
            }
            constructor(e3) {
              super(), this.options = e3, this.onRenderEmitter = this.register(new r.EventEmitter()), this.onRender = this.onRenderEmitter.event, this._onDispose = this.register(new r.EventEmitter()), this.onDispose = this._onDispose.event, this._cachedBg = null, this._cachedFg = null, this.marker = e3.marker, this.options.overviewRulerOptions && !this.options.overviewRulerOptions.position && (this.options.overviewRulerOptions.position = "full");
            }
            dispose() {
              this._onDispose.fire(), super.dispose();
            }
          }
        }, 4348: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.InstantiationService = t2.ServiceCollection = void 0;
          const s2 = i2(2585), r = i2(8343);
          class n {
            constructor(...e3) {
              this._entries = /* @__PURE__ */ new Map();
              for (const [t3, i3] of e3) this.set(t3, i3);
            }
            set(e3, t3) {
              const i3 = this._entries.get(e3);
              return this._entries.set(e3, t3), i3;
            }
            forEach(e3) {
              for (const [t3, i3] of this._entries.entries()) e3(t3, i3);
            }
            has(e3) {
              return this._entries.has(e3);
            }
            get(e3) {
              return this._entries.get(e3);
            }
          }
          t2.ServiceCollection = n, t2.InstantiationService = class {
            constructor() {
              this._services = new n(), this._services.set(s2.IInstantiationService, this);
            }
            setService(e3, t3) {
              this._services.set(e3, t3);
            }
            getService(e3) {
              return this._services.get(e3);
            }
            createInstance(e3, ...t3) {
              const i3 = (0, r.getServiceDependencies)(e3).sort(((e4, t4) => e4.index - t4.index)), s3 = [];
              for (const t4 of i3) {
                const i4 = this._services.get(t4.id);
                if (!i4) throw new Error(`[createInstance] ${e3.name} depends on UNKNOWN service ${t4.id}.`);
                s3.push(i4);
              }
              const n2 = i3.length > 0 ? i3[0].index : t3.length;
              if (t3.length !== n2) throw new Error(`[createInstance] First service dependency of ${e3.name} at position ${n2 + 1} conflicts with ${t3.length} static arguments`);
              return new e3(...[...t3, ...s3]);
            }
          };
        }, 7866: function(e2, t2, i2) {
          var s2 = this && this.__decorate || function(e3, t3, i3, s3) {
            var r2, n2 = arguments.length, o2 = n2 < 3 ? t3 : null === s3 ? s3 = Object.getOwnPropertyDescriptor(t3, i3) : s3;
            if ("object" == typeof Reflect && "function" == typeof Reflect.decorate) o2 = Reflect.decorate(e3, t3, i3, s3);
            else for (var a2 = e3.length - 1; a2 >= 0; a2--) (r2 = e3[a2]) && (o2 = (n2 < 3 ? r2(o2) : n2 > 3 ? r2(t3, i3, o2) : r2(t3, i3)) || o2);
            return n2 > 3 && o2 && Object.defineProperty(t3, i3, o2), o2;
          }, r = this && this.__param || function(e3, t3) {
            return function(i3, s3) {
              t3(i3, s3, e3);
            };
          };
          Object.defineProperty(t2, "__esModule", { value: true }), t2.traceCall = t2.setTraceLogger = t2.LogService = void 0;
          const n = i2(844), o = i2(2585), a = { trace: o.LogLevelEnum.TRACE, debug: o.LogLevelEnum.DEBUG, info: o.LogLevelEnum.INFO, warn: o.LogLevelEnum.WARN, error: o.LogLevelEnum.ERROR, off: o.LogLevelEnum.OFF };
          let h, c = t2.LogService = class extends n.Disposable {
            get logLevel() {
              return this._logLevel;
            }
            constructor(e3) {
              super(), this._optionsService = e3, this._logLevel = o.LogLevelEnum.OFF, this._updateLogLevel(), this.register(this._optionsService.onSpecificOptionChange("logLevel", (() => this._updateLogLevel()))), h = this;
            }
            _updateLogLevel() {
              this._logLevel = a[this._optionsService.rawOptions.logLevel];
            }
            _evalLazyOptionalParams(e3) {
              for (let t3 = 0; t3 < e3.length; t3++) "function" == typeof e3[t3] && (e3[t3] = e3[t3]());
            }
            _log(e3, t3, i3) {
              this._evalLazyOptionalParams(i3), e3.call(console, (this._optionsService.options.logger ? "" : "xterm.js: ") + t3, ...i3);
            }
            trace(e3, ...t3) {
              this._logLevel <= o.LogLevelEnum.TRACE && this._log(this._optionsService.options.logger?.trace.bind(this._optionsService.options.logger) ?? console.log, e3, t3);
            }
            debug(e3, ...t3) {
              this._logLevel <= o.LogLevelEnum.DEBUG && this._log(this._optionsService.options.logger?.debug.bind(this._optionsService.options.logger) ?? console.log, e3, t3);
            }
            info(e3, ...t3) {
              this._logLevel <= o.LogLevelEnum.INFO && this._log(this._optionsService.options.logger?.info.bind(this._optionsService.options.logger) ?? console.info, e3, t3);
            }
            warn(e3, ...t3) {
              this._logLevel <= o.LogLevelEnum.WARN && this._log(this._optionsService.options.logger?.warn.bind(this._optionsService.options.logger) ?? console.warn, e3, t3);
            }
            error(e3, ...t3) {
              this._logLevel <= o.LogLevelEnum.ERROR && this._log(this._optionsService.options.logger?.error.bind(this._optionsService.options.logger) ?? console.error, e3, t3);
            }
          };
          t2.LogService = c = s2([r(0, o.IOptionsService)], c), t2.setTraceLogger = function(e3) {
            h = e3;
          }, t2.traceCall = function(e3, t3, i3) {
            if ("function" != typeof i3.value) throw new Error("not supported");
            const s3 = i3.value;
            i3.value = function(...e4) {
              if (h.logLevel !== o.LogLevelEnum.TRACE) return s3.apply(this, e4);
              h.trace(`GlyphRenderer#${s3.name}(${e4.map(((e5) => JSON.stringify(e5))).join(", ")})`);
              const t4 = s3.apply(this, e4);
              return h.trace(`GlyphRenderer#${s3.name} return`, t4), t4;
            };
          };
        }, 7302: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.OptionsService = t2.DEFAULT_OPTIONS = void 0;
          const s2 = i2(8460), r = i2(844), n = i2(6114);
          t2.DEFAULT_OPTIONS = { cols: 80, rows: 24, cursorBlink: false, cursorStyle: "block", cursorWidth: 1, cursorInactiveStyle: "outline", customGlyphs: true, drawBoldTextInBrightColors: true, documentOverride: null, fastScrollModifier: "alt", fastScrollSensitivity: 5, fontFamily: "courier-new, courier, monospace", fontSize: 15, fontWeight: "normal", fontWeightBold: "bold", ignoreBracketedPasteMode: false, lineHeight: 1, letterSpacing: 0, linkHandler: null, logLevel: "info", logger: null, scrollback: 1e3, scrollOnUserInput: true, scrollSensitivity: 1, screenReaderMode: false, smoothScrollDuration: 0, macOptionIsMeta: false, macOptionClickForcesSelection: false, minimumContrastRatio: 1, disableStdin: false, allowProposedApi: false, allowTransparency: false, tabStopWidth: 8, theme: {}, rescaleOverlappingGlyphs: false, rightClickSelectsWord: n.isMac, windowOptions: {}, windowsMode: false, windowsPty: {}, wordSeparator: " ()[]{}',\"`", altClickMovesCursor: true, convertEol: false, termName: "xterm", cancelEvents: false, overviewRulerWidth: 0 };
          const o = ["normal", "bold", "100", "200", "300", "400", "500", "600", "700", "800", "900"];
          class a extends r.Disposable {
            constructor(e3) {
              super(), this._onOptionChange = this.register(new s2.EventEmitter()), this.onOptionChange = this._onOptionChange.event;
              const i3 = { ...t2.DEFAULT_OPTIONS };
              for (const t3 in e3) if (t3 in i3) try {
                const s3 = e3[t3];
                i3[t3] = this._sanitizeAndValidateOption(t3, s3);
              } catch (e4) {
                console.error(e4);
              }
              this.rawOptions = i3, this.options = { ...i3 }, this._setupOptions(), this.register((0, r.toDisposable)((() => {
                this.rawOptions.linkHandler = null, this.rawOptions.documentOverride = null;
              })));
            }
            onSpecificOptionChange(e3, t3) {
              return this.onOptionChange(((i3) => {
                i3 === e3 && t3(this.rawOptions[e3]);
              }));
            }
            onMultipleOptionChange(e3, t3) {
              return this.onOptionChange(((i3) => {
                -1 !== e3.indexOf(i3) && t3();
              }));
            }
            _setupOptions() {
              const e3 = (e4) => {
                if (!(e4 in t2.DEFAULT_OPTIONS)) throw new Error(`No option with key "${e4}"`);
                return this.rawOptions[e4];
              }, i3 = (e4, i4) => {
                if (!(e4 in t2.DEFAULT_OPTIONS)) throw new Error(`No option with key "${e4}"`);
                i4 = this._sanitizeAndValidateOption(e4, i4), this.rawOptions[e4] !== i4 && (this.rawOptions[e4] = i4, this._onOptionChange.fire(e4));
              };
              for (const t3 in this.rawOptions) {
                const s3 = { get: e3.bind(this, t3), set: i3.bind(this, t3) };
                Object.defineProperty(this.options, t3, s3);
              }
            }
            _sanitizeAndValidateOption(e3, i3) {
              switch (e3) {
                case "cursorStyle":
                  if (i3 || (i3 = t2.DEFAULT_OPTIONS[e3]), !/* @__PURE__ */ (function(e4) {
                    return "block" === e4 || "underline" === e4 || "bar" === e4;
                  })(i3)) throw new Error(`"${i3}" is not a valid value for ${e3}`);
                  break;
                case "wordSeparator":
                  i3 || (i3 = t2.DEFAULT_OPTIONS[e3]);
                  break;
                case "fontWeight":
                case "fontWeightBold":
                  if ("number" == typeof i3 && 1 <= i3 && i3 <= 1e3) break;
                  i3 = o.includes(i3) ? i3 : t2.DEFAULT_OPTIONS[e3];
                  break;
                case "cursorWidth":
                  i3 = Math.floor(i3);
                case "lineHeight":
                case "tabStopWidth":
                  if (i3 < 1) throw new Error(`${e3} cannot be less than 1, value: ${i3}`);
                  break;
                case "minimumContrastRatio":
                  i3 = Math.max(1, Math.min(21, Math.round(10 * i3) / 10));
                  break;
                case "scrollback":
                  if ((i3 = Math.min(i3, 4294967295)) < 0) throw new Error(`${e3} cannot be less than 0, value: ${i3}`);
                  break;
                case "fastScrollSensitivity":
                case "scrollSensitivity":
                  if (i3 <= 0) throw new Error(`${e3} cannot be less than or equal to 0, value: ${i3}`);
                  break;
                case "rows":
                case "cols":
                  if (!i3 && 0 !== i3) throw new Error(`${e3} must be numeric, value: ${i3}`);
                  break;
                case "windowsPty":
                  i3 = i3 ?? {};
              }
              return i3;
            }
          }
          t2.OptionsService = a;
        }, 2660: function(e2, t2, i2) {
          var s2 = this && this.__decorate || function(e3, t3, i3, s3) {
            var r2, n2 = arguments.length, o2 = n2 < 3 ? t3 : null === s3 ? s3 = Object.getOwnPropertyDescriptor(t3, i3) : s3;
            if ("object" == typeof Reflect && "function" == typeof Reflect.decorate) o2 = Reflect.decorate(e3, t3, i3, s3);
            else for (var a = e3.length - 1; a >= 0; a--) (r2 = e3[a]) && (o2 = (n2 < 3 ? r2(o2) : n2 > 3 ? r2(t3, i3, o2) : r2(t3, i3)) || o2);
            return n2 > 3 && o2 && Object.defineProperty(t3, i3, o2), o2;
          }, r = this && this.__param || function(e3, t3) {
            return function(i3, s3) {
              t3(i3, s3, e3);
            };
          };
          Object.defineProperty(t2, "__esModule", { value: true }), t2.OscLinkService = void 0;
          const n = i2(2585);
          let o = t2.OscLinkService = class {
            constructor(e3) {
              this._bufferService = e3, this._nextId = 1, this._entriesWithId = /* @__PURE__ */ new Map(), this._dataByLinkId = /* @__PURE__ */ new Map();
            }
            registerLink(e3) {
              const t3 = this._bufferService.buffer;
              if (void 0 === e3.id) {
                const i4 = t3.addMarker(t3.ybase + t3.y), s4 = { data: e3, id: this._nextId++, lines: [i4] };
                return i4.onDispose((() => this._removeMarkerFromLink(s4, i4))), this._dataByLinkId.set(s4.id, s4), s4.id;
              }
              const i3 = e3, s3 = this._getEntryIdKey(i3), r2 = this._entriesWithId.get(s3);
              if (r2) return this.addLineToLink(r2.id, t3.ybase + t3.y), r2.id;
              const n2 = t3.addMarker(t3.ybase + t3.y), o2 = { id: this._nextId++, key: this._getEntryIdKey(i3), data: i3, lines: [n2] };
              return n2.onDispose((() => this._removeMarkerFromLink(o2, n2))), this._entriesWithId.set(o2.key, o2), this._dataByLinkId.set(o2.id, o2), o2.id;
            }
            addLineToLink(e3, t3) {
              const i3 = this._dataByLinkId.get(e3);
              if (i3 && i3.lines.every(((e4) => e4.line !== t3))) {
                const e4 = this._bufferService.buffer.addMarker(t3);
                i3.lines.push(e4), e4.onDispose((() => this._removeMarkerFromLink(i3, e4)));
              }
            }
            getLinkData(e3) {
              return this._dataByLinkId.get(e3)?.data;
            }
            _getEntryIdKey(e3) {
              return `${e3.id};;${e3.uri}`;
            }
            _removeMarkerFromLink(e3, t3) {
              const i3 = e3.lines.indexOf(t3);
              -1 !== i3 && (e3.lines.splice(i3, 1), 0 === e3.lines.length && (void 0 !== e3.data.id && this._entriesWithId.delete(e3.key), this._dataByLinkId.delete(e3.id)));
            }
          };
          t2.OscLinkService = o = s2([r(0, n.IBufferService)], o);
        }, 8343: (e2, t2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.createDecorator = t2.getServiceDependencies = t2.serviceRegistry = void 0;
          const i2 = "di$target", s2 = "di$dependencies";
          t2.serviceRegistry = /* @__PURE__ */ new Map(), t2.getServiceDependencies = function(e3) {
            return e3[s2] || [];
          }, t2.createDecorator = function(e3) {
            if (t2.serviceRegistry.has(e3)) return t2.serviceRegistry.get(e3);
            const r = function(e4, t3, n) {
              if (3 !== arguments.length) throw new Error("@IServiceName-decorator can only be used to decorate a parameter");
              !(function(e5, t4, r2) {
                t4[i2] === t4 ? t4[s2].push({ id: e5, index: r2 }) : (t4[s2] = [{ id: e5, index: r2 }], t4[i2] = t4);
              })(r, e4, n);
            };
            return r.toString = () => e3, t2.serviceRegistry.set(e3, r), r;
          };
        }, 2585: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.IDecorationService = t2.IUnicodeService = t2.IOscLinkService = t2.IOptionsService = t2.ILogService = t2.LogLevelEnum = t2.IInstantiationService = t2.ICharsetService = t2.ICoreService = t2.ICoreMouseService = t2.IBufferService = void 0;
          const s2 = i2(8343);
          var r;
          t2.IBufferService = (0, s2.createDecorator)("BufferService"), t2.ICoreMouseService = (0, s2.createDecorator)("CoreMouseService"), t2.ICoreService = (0, s2.createDecorator)("CoreService"), t2.ICharsetService = (0, s2.createDecorator)("CharsetService"), t2.IInstantiationService = (0, s2.createDecorator)("InstantiationService"), (function(e3) {
            e3[e3.TRACE = 0] = "TRACE", e3[e3.DEBUG = 1] = "DEBUG", e3[e3.INFO = 2] = "INFO", e3[e3.WARN = 3] = "WARN", e3[e3.ERROR = 4] = "ERROR", e3[e3.OFF = 5] = "OFF";
          })(r || (t2.LogLevelEnum = r = {})), t2.ILogService = (0, s2.createDecorator)("LogService"), t2.IOptionsService = (0, s2.createDecorator)("OptionsService"), t2.IOscLinkService = (0, s2.createDecorator)("OscLinkService"), t2.IUnicodeService = (0, s2.createDecorator)("UnicodeService"), t2.IDecorationService = (0, s2.createDecorator)("DecorationService");
        }, 1480: (e2, t2, i2) => {
          Object.defineProperty(t2, "__esModule", { value: true }), t2.UnicodeService = void 0;
          const s2 = i2(8460), r = i2(225);
          class n {
            static extractShouldJoin(e3) {
              return 0 != (1 & e3);
            }
            static extractWidth(e3) {
              return e3 >> 1 & 3;
            }
            static extractCharKind(e3) {
              return e3 >> 3;
            }
            static createPropertyValue(e3, t3, i3 = false) {
              return (16777215 & e3) << 3 | (3 & t3) << 1 | (i3 ? 1 : 0);
            }
            constructor() {
              this._providers = /* @__PURE__ */ Object.create(null), this._active = "", this._onChange = new s2.EventEmitter(), this.onChange = this._onChange.event;
              const e3 = new r.UnicodeV6();
              this.register(e3), this._active = e3.version, this._activeProvider = e3;
            }
            dispose() {
              this._onChange.dispose();
            }
            get versions() {
              return Object.keys(this._providers);
            }
            get activeVersion() {
              return this._active;
            }
            set activeVersion(e3) {
              if (!this._providers[e3]) throw new Error(`unknown Unicode version "${e3}"`);
              this._active = e3, this._activeProvider = this._providers[e3], this._onChange.fire(e3);
            }
            register(e3) {
              this._providers[e3.version] = e3;
            }
            wcwidth(e3) {
              return this._activeProvider.wcwidth(e3);
            }
            getStringCellWidth(e3) {
              let t3 = 0, i3 = 0;
              const s3 = e3.length;
              for (let r2 = 0; r2 < s3; ++r2) {
                let o = e3.charCodeAt(r2);
                if (55296 <= o && o <= 56319) {
                  if (++r2 >= s3) return t3 + this.wcwidth(o);
                  const i4 = e3.charCodeAt(r2);
                  56320 <= i4 && i4 <= 57343 ? o = 1024 * (o - 55296) + i4 - 56320 + 65536 : t3 += this.wcwidth(i4);
                }
                const a = this.charProperties(o, i3);
                let h = n.extractWidth(a);
                n.extractShouldJoin(a) && (h -= n.extractWidth(i3)), t3 += h, i3 = a;
              }
              return t3;
            }
            charProperties(e3, t3) {
              return this._activeProvider.charProperties(e3, t3);
            }
          }
          t2.UnicodeService = n;
        } }, t = {};
        function i(s2) {
          var r = t[s2];
          if (void 0 !== r) return r.exports;
          var n = t[s2] = { exports: {} };
          return e[s2].call(n.exports, n, n.exports, i), n.exports;
        }
        var s = {};
        return (() => {
          var e2 = s;
          Object.defineProperty(e2, "__esModule", { value: true }), e2.Terminal = void 0;
          const t2 = i(9042), r = i(3236), n = i(844), o = i(5741), a = i(8285), h = i(7975), c = i(7090), l = ["cols", "rows"];
          class d extends n.Disposable {
            constructor(e3) {
              super(), this._core = this.register(new r.Terminal(e3)), this._addonManager = this.register(new o.AddonManager()), this._publicOptions = { ...this._core.options };
              const t3 = (e4) => this._core.options[e4], i2 = (e4, t4) => {
                this._checkReadonlyOptions(e4), this._core.options[e4] = t4;
              };
              for (const e4 in this._core.options) {
                const s2 = { get: t3.bind(this, e4), set: i2.bind(this, e4) };
                Object.defineProperty(this._publicOptions, e4, s2);
              }
            }
            _checkReadonlyOptions(e3) {
              if (l.includes(e3)) throw new Error(`Option "${e3}" can only be set in the constructor`);
            }
            _checkProposedApi() {
              if (!this._core.optionsService.rawOptions.allowProposedApi) throw new Error("You must set the allowProposedApi option to true to use proposed API");
            }
            get onBell() {
              return this._core.onBell;
            }
            get onBinary() {
              return this._core.onBinary;
            }
            get onCursorMove() {
              return this._core.onCursorMove;
            }
            get onData() {
              return this._core.onData;
            }
            get onKey() {
              return this._core.onKey;
            }
            get onLineFeed() {
              return this._core.onLineFeed;
            }
            get onRender() {
              return this._core.onRender;
            }
            get onResize() {
              return this._core.onResize;
            }
            get onScroll() {
              return this._core.onScroll;
            }
            get onSelectionChange() {
              return this._core.onSelectionChange;
            }
            get onTitleChange() {
              return this._core.onTitleChange;
            }
            get onWriteParsed() {
              return this._core.onWriteParsed;
            }
            get element() {
              return this._core.element;
            }
            get parser() {
              return this._parser || (this._parser = new h.ParserApi(this._core)), this._parser;
            }
            get unicode() {
              return this._checkProposedApi(), new c.UnicodeApi(this._core);
            }
            get textarea() {
              return this._core.textarea;
            }
            get rows() {
              return this._core.rows;
            }
            get cols() {
              return this._core.cols;
            }
            get buffer() {
              return this._buffer || (this._buffer = this.register(new a.BufferNamespaceApi(this._core))), this._buffer;
            }
            get markers() {
              return this._checkProposedApi(), this._core.markers;
            }
            get modes() {
              const e3 = this._core.coreService.decPrivateModes;
              let t3 = "none";
              switch (this._core.coreMouseService.activeProtocol) {
                case "X10":
                  t3 = "x10";
                  break;
                case "VT200":
                  t3 = "vt200";
                  break;
                case "DRAG":
                  t3 = "drag";
                  break;
                case "ANY":
                  t3 = "any";
              }
              return { applicationCursorKeysMode: e3.applicationCursorKeys, applicationKeypadMode: e3.applicationKeypad, bracketedPasteMode: e3.bracketedPasteMode, insertMode: this._core.coreService.modes.insertMode, mouseTrackingMode: t3, originMode: e3.origin, reverseWraparoundMode: e3.reverseWraparound, sendFocusMode: e3.sendFocus, wraparoundMode: e3.wraparound };
            }
            get options() {
              return this._publicOptions;
            }
            set options(e3) {
              for (const t3 in e3) this._publicOptions[t3] = e3[t3];
            }
            blur() {
              this._core.blur();
            }
            focus() {
              this._core.focus();
            }
            input(e3, t3 = true) {
              this._core.input(e3, t3);
            }
            resize(e3, t3) {
              this._verifyIntegers(e3, t3), this._core.resize(e3, t3);
            }
            open(e3) {
              this._core.open(e3);
            }
            attachCustomKeyEventHandler(e3) {
              this._core.attachCustomKeyEventHandler(e3);
            }
            attachCustomWheelEventHandler(e3) {
              this._core.attachCustomWheelEventHandler(e3);
            }
            registerLinkProvider(e3) {
              return this._core.registerLinkProvider(e3);
            }
            registerCharacterJoiner(e3) {
              return this._checkProposedApi(), this._core.registerCharacterJoiner(e3);
            }
            deregisterCharacterJoiner(e3) {
              this._checkProposedApi(), this._core.deregisterCharacterJoiner(e3);
            }
            registerMarker(e3 = 0) {
              return this._verifyIntegers(e3), this._core.registerMarker(e3);
            }
            registerDecoration(e3) {
              return this._checkProposedApi(), this._verifyPositiveIntegers(e3.x ?? 0, e3.width ?? 0, e3.height ?? 0), this._core.registerDecoration(e3);
            }
            hasSelection() {
              return this._core.hasSelection();
            }
            select(e3, t3, i2) {
              this._verifyIntegers(e3, t3, i2), this._core.select(e3, t3, i2);
            }
            getSelection() {
              return this._core.getSelection();
            }
            getSelectionPosition() {
              return this._core.getSelectionPosition();
            }
            clearSelection() {
              this._core.clearSelection();
            }
            selectAll() {
              this._core.selectAll();
            }
            selectLines(e3, t3) {
              this._verifyIntegers(e3, t3), this._core.selectLines(e3, t3);
            }
            dispose() {
              super.dispose();
            }
            scrollLines(e3) {
              this._verifyIntegers(e3), this._core.scrollLines(e3);
            }
            scrollPages(e3) {
              this._verifyIntegers(e3), this._core.scrollPages(e3);
            }
            scrollToTop() {
              this._core.scrollToTop();
            }
            scrollToBottom() {
              this._core.scrollToBottom();
            }
            scrollToLine(e3) {
              this._verifyIntegers(e3), this._core.scrollToLine(e3);
            }
            clear() {
              this._core.clear();
            }
            write(e3, t3) {
              this._core.write(e3, t3);
            }
            writeln(e3, t3) {
              this._core.write(e3), this._core.write("\r\n", t3);
            }
            paste(e3) {
              this._core.paste(e3);
            }
            refresh(e3, t3) {
              this._verifyIntegers(e3, t3), this._core.refresh(e3, t3);
            }
            reset() {
              this._core.reset();
            }
            clearTextureAtlas() {
              this._core.clearTextureAtlas();
            }
            loadAddon(e3) {
              this._addonManager.loadAddon(this, e3);
            }
            static get strings() {
              return t2;
            }
            _verifyIntegers(...e3) {
              for (const t3 of e3) if (t3 === 1 / 0 || isNaN(t3) || t3 % 1 != 0) throw new Error("This API only accepts integers");
            }
            _verifyPositiveIntegers(...e3) {
              for (const t3 of e3) if (t3 && (t3 === 1 / 0 || isNaN(t3) || t3 % 1 != 0 || t3 < 0)) throw new Error("This API only accepts positive integers");
            }
          }
          e2.Terminal = d;
        })(), s;
      })()));
    }
  });

  // src/renderer/renderer.ts
  var import_addon_fit = __toESM(require_addon_fit(), 1);

  // src/renderer/terminal-output.ts
  function createArrowRepeat(term, kind) {
    let pending;
    function allow(event) {
      const { key, type, repeat } = event;
      if (kind !== "ssh" || key !== "ArrowLeft" && key !== "ArrowRight") return true;
      if (type === "keyup" && pending?.key === key) pending = void 0;
      if (type !== "keydown" || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return true;
      const buffer = term.buffer.active;
      if (buffer.type !== "normal" || term.modes.applicationCursorKeysMode || term.modes.mouseTrackingMode !== "none") return true;
      if (repeat && pending?.key === key) return false;
      pending = { key, column: buffer.cursorX, row: buffer.cursorY };
      return true;
    }
    function rendered() {
      if (!pending) return;
      const { cursorX, cursorY } = term.buffer.active;
      const delta = cursorY - pending.row || cursorX - pending.column;
      if (pending.key === "ArrowLeft" ? delta < 0 : delta > 0) pending = void 0;
    }
    return { allow, rendered };
  }
  var BASH_SUBMIT = "\r\n\x1B[?2004l\r";
  var PASTE_ON = "\x1B[?2004h";
  var BELL = "\x07";
  var STRING_END = "\x1B\\";
  var BOUNDARIES = /\r\n\x1b\[\?2004l\r|\x1b\[\?2004h|\x1b\]133;A(?:\x07|\x1b\\)|\x07|\x1b\\/g;
  var OVERLAP = BASH_SUBMIT.length - 1;
  function matchColoredPrompt(term) {
    let expected = "";
    let matched = 0;
    term.onTitleChange((title) => {
      const userHost = /^([\w.-]+@[\w.-]+): /.exec(title)?.[1];
      expected = userHost ? "\x1B[01;32m" + userHost + "\x1B[00m:" : "";
      matched = 0;
    });
    function check(bytes) {
      if (!expected) return bytes;
      const previous = matched;
      let i = 0;
      while (i < bytes.length && bytes[i] === expected.charCodeAt(matched)) {
        i++;
        matched++;
      }
      if (matched < expected.length && i === bytes.length) return bytes.subarray(i);
      const buffer = term.buffer.active;
      if (matched === expected.length && buffer.type === "normal" && buffer.cursorX > 0) term.write("\r\n");
      if (previous) term.write(expected.slice(0, previous));
      expected = "";
      matched = 0;
      return bytes;
    }
    function finishBatch() {
      if (!matched) return;
      term.write(expected.slice(0, matched));
      expected = "";
      matched = 0;
    }
    return { check, finishBatch };
  }
  function createTerminalOutput(term, kind) {
    if (kind === "local") return (data) => term.write(data);
    const decoder = new TextDecoder("latin1");
    const prompt = matchColoredPrompt(term);
    let suffix = "";
    let submitted = false;
    let pending = Promise.resolve();
    async function writeChunk(data) {
      const text = suffix + decoder.decode(data);
      const overlap = suffix.length;
      suffix = text.slice(-OVERLAP);
      let start = 0;
      for (const match of text.matchAll(BOUNDARIES)) {
        const end = match.index + match[0].length - overlap;
        if (end <= 0) continue;
        if (match[0] === PASTE_ON && !submitted) continue;
        const bytes = prompt.check(data.subarray(start, end));
        await new Promise((resolve) => term.write(bytes, resolve));
        start = end;
        if (match[0] === BELL || match[0] === STRING_END) continue;
        const buffer = term.buffer.active;
        if (buffer.type !== "normal") continue;
        submitted = match[0] === BASH_SUBMIT;
        if (!submitted && buffer.cursorX > 0) term.write("\r\n");
      }
      const rest = prompt.check(data.subarray(start));
      if (rest.length) term.write(rest);
    }
    return (data) => {
      const current = pending.then(async () => {
        await writeChunk(data);
        if (pending === current) prompt.finishBatch();
      });
      pending = current;
      return current;
    };
  }
  function decodeTerminalBytes(encoded) {
    const native = Uint8Array;
    if (native.fromBase64) return native.fromBase64(encoded);
    const binary = atob(encoded);
    const data = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) data[i] = binary.charCodeAt(i);
    return data;
  }

  // src/renderer/renderer.ts
  var import_xterm = __toESM(require_xterm(), 1);

  // src/renderer/api-client.ts
  function resolveClientToken() {
    if (typeof window !== "undefined") {
      if (window.__TIANSHELL_TOKEN__) return window.__TIANSHELL_TOKEN__;
      const q = new URLSearchParams(window.location.search).get("token");
      if (q) return q;
    }
    return "";
  }
  async function apiRequest(path, init = {}) {
    const token = resolveClientToken();
    const headers = new Headers(init.headers);
    if (token) headers.set("x-tianshell-token", token);
    if (init.body && typeof init.body === "string" && !headers.has("content-type")) {
      headers.set("content-type", "application/json");
    }
    const resp = await fetch(path, { ...init, headers });
    return readApiResult(resp.status, await resp.text());
  }
  function readApiResult(status, raw) {
    const body = raw.trim();
    if (body.startsWith("{")) {
      try {
        const parsed = JSON.parse(body);
        if (parsed && typeof parsed === "object" && typeof parsed.ok === "boolean") {
          if (!parsed.ok) {
            const message = typeof parsed.error === "string" && parsed.error ? parsed.error : `\u8BF7\u6C42\u5931\u8D25 (${status})`;
            throw new Error(message);
          }
          return parsed.data;
        }
      } catch (err) {
        if (err instanceof Error && !(err instanceof SyntaxError)) throw err;
      }
    }
    if (status === 413) throw new Error("\u8BF7\u6C42\u4F53\u8FC7\u5927 (413)");
    throw new Error(body || `\u8BF7\u6C42\u5931\u8D25 (${status})`);
  }
  var webApi = {
    getHosts: () => apiRequest("/api/hosts"),
    // 桌面授权只随保存主机的请求发送，不能交给 MCP 或外部链接。
    saveHost: (draft) => {
      const grant = window.__TIANSHELL_DESKTOP__;
      return apiRequest("/api/hosts", {
        method: "POST",
        body: JSON.stringify(draft),
        headers: grant ? { Authorization: "Bearer " + grant } : void 0,
        redirect: "error"
      });
    },
    deleteHost: (id) => apiRequest(`/api/hosts/${encodeURIComponent(id)}`, { method: "DELETE" }),
    deleteHosts: (ids) => apiRequest("/api/hosts/batch-delete", {
      method: "POST",
      body: JSON.stringify({ ids })
    }),
    moveHostGroup: (id, groupId) => apiRequest(`/api/hosts/${encodeURIComponent(id)}/group`, {
      method: "PUT",
      body: JSON.stringify({ groupId })
    }),
    moveHostsGroup: (ids, groupId) => apiRequest("/api/hosts/group", {
      method: "PUT",
      body: JSON.stringify({ ids, groupId })
    }),
    saveGroup: (name, id, parentId) => apiRequest("/api/groups", {
      method: "POST",
      body: JSON.stringify(parentId === void 0 ? { name, id } : { name, id, parentId })
    }),
    reorderGroups: (payload) => apiRequest("/api/groups/order", {
      method: "PUT",
      body: JSON.stringify(payload)
    }),
    deleteGroup: (id) => apiRequest(`/api/groups/${encodeURIComponent(id)}`, { method: "DELETE" }),
    listHistory: (query = "") => {
      const params = new URLSearchParams({ limit: "80" });
      if (query.trim()) params.set("q", query.trim());
      return apiRequest(`/api/history?${params.toString()}`);
    },
    listSnippets: () => apiRequest("/api/snippets"),
    saveSnippet: (draft) => apiRequest("/api/snippets", { method: "POST", body: JSON.stringify(draft) }),
    deleteSnippet: (id) => apiRequest(`/api/snippets/${encodeURIComponent(id)}`, { method: "DELETE" }),
    listTunnels: () => apiRequest("/api/tunnels"),
    saveTunnel: (rule) => apiRequest("/api/tunnels", { method: "POST", body: JSON.stringify(rule) }),
    deleteTunnel: (id) => apiRequest(`/api/tunnels/${encodeURIComponent(id)}`, { method: "DELETE" }),
    startTunnel: (id) => apiRequest("/api/tunnels/start", { method: "POST", body: JSON.stringify({ id }) }),
    stopTunnel: (id) => apiRequest("/api/tunnels/stop", { method: "POST", body: JSON.stringify({ id }) }),
    getSettings: () => apiRequest("/api/settings"),
    updateSettings: (patch) => apiRequest("/api/settings", { method: "PUT", body: JSON.stringify(patch) }),
    openSession: (payload, signal) => apiRequest("/api/sessions", { method: "POST", body: JSON.stringify(payload), signal }),
    closeSession: (sessionId) => apiRequest(`/api/sessions/${encodeURIComponent(sessionId)}`, { method: "DELETE" }),
    sftpList: (sid, dirPath) => apiRequest(`/api/sessions/${encodeURIComponent(sid)}/sftp/list?path=${encodeURIComponent(dirPath)}`),
    sftpListResolved: (sid, dirPath) => apiRequest(
      `/api/sessions/${encodeURIComponent(sid)}/sftp/list?path=${encodeURIComponent(dirPath)}&includeDir=true`
    ),
    sftpReadText: (sid, filePath) => apiRequest(`/api/sessions/${encodeURIComponent(sid)}/sftp/text?path=${encodeURIComponent(filePath)}`),
    sftpWriteText: (sid, filePath, content) => apiRequest(`/api/sessions/${encodeURIComponent(sid)}/sftp/text`, {
      method: "PUT",
      body: JSON.stringify({ path: filePath, content })
    }),
    sftpMkdir: (sid, dirPath) => apiRequest(`/api/sessions/${encodeURIComponent(sid)}/sftp/mkdir`, { method: "POST", body: JSON.stringify({ path: dirPath }) }),
    sftpRename: (sid, oldPath, newPath) => apiRequest(`/api/sessions/${encodeURIComponent(sid)}/sftp/rename`, {
      method: "POST",
      body: JSON.stringify({ oldPath, newPath })
    }),
    sftpDelete: (sid, targetPath) => apiRequest(`/api/sessions/${encodeURIComponent(sid)}/sftp/delete`, { method: "POST", body: JSON.stringify({ path: targetPath }) }),
    sftpStat: (sid, targetPath) => apiRequest(`/api/sessions/${encodeURIComponent(sid)}/sftp/stat?path=${encodeURIComponent(targetPath)}`),
    sftpChmod: (sid, targetPath, mode) => apiRequest(`/api/sessions/${encodeURIComponent(sid)}/sftp/chmod`, {
      method: "POST",
      body: JSON.stringify({ path: targetPath, mode })
    }),
    sftpDownloadGrant: (sid, targetPath, kind, opts) => apiRequest(`/api/sessions/${encodeURIComponent(sid)}/sftp/download-grant`, {
      method: "POST",
      body: JSON.stringify({
        path: targetPath,
        kind,
        ...opts?.compress !== void 0 ? { compress: opts.compress } : {},
        ...opts?.items?.length ? { items: opts.items } : {}
      })
    }),
    sftpDownloadToDisk: (sid, targetPath, kind, opts) => apiRequest(
      `/api/sessions/${encodeURIComponent(sid)}/sftp/download-to-disk`,
      {
        method: "POST",
        body: JSON.stringify({
          path: targetPath,
          kind,
          ...opts?.compress !== void 0 ? { compress: opts.compress } : {},
          ...opts?.items?.length ? { items: opts.items } : {}
        })
      }
    ),
    pickLocalDir: (initialDir) => apiRequest("/api/local/pick-dir", {
      method: "POST",
      body: JSON.stringify(initialDir ? { initialDir } : {})
    }),
    openLocalFile: (filePath, reveal = false) => apiRequest("/api/local/open", {
      method: "POST",
      body: JSON.stringify({ path: filePath, reveal })
    }),
    openDownloadDir: () => apiRequest("/api/local/open-download-dir", {
      method: "POST",
      body: JSON.stringify({})
    }),
    writeCursorMcp: () => apiRequest("/api/mcp/cursor", {
      method: "POST",
      body: JSON.stringify({ confirm: true })
    }),
    syncAllMcp: () => apiRequest("/api/mcp/sync-all", {
      method: "POST",
      body: JSON.stringify({})
    }),
    sftpUploadFile: async (sid, targetPath, file, opts) => {
      const params = new URLSearchParams({
        path: targetPath,
        total: String(file.size)
      });
      if (opts?.ensureParent) params.set("ensureParent", "true");
      return apiRequest(
        `/api/sessions/${encodeURIComponent(sid)}/sftp/upload?${params.toString()}`,
        { method: "POST", body: file, signal: opts?.signal }
      );
    },
    sftpUploadInit: (sid, payload) => apiRequest(
      `/api/sessions/${encodeURIComponent(sid)}/sftp/upload/init`,
      { method: "POST", body: JSON.stringify(payload) }
    ),
    sftpUploadChunk: (sid, uploadId, offset, chunk, signal) => apiRequest(
      `/api/sessions/${encodeURIComponent(sid)}/sftp/upload/${encodeURIComponent(uploadId)}/chunk?offset=${offset}`,
      { method: "PUT", body: chunk, signal }
    ),
    sftpUploadComplete: (sid, uploadId) => apiRequest(
      `/api/sessions/${encodeURIComponent(sid)}/sftp/upload/${encodeURIComponent(uploadId)}/complete`,
      { method: "POST", body: JSON.stringify({}) }
    ),
    sftpUploadAbort: (sid, uploadId) => apiRequest(
      `/api/sessions/${encodeURIComponent(sid)}/sftp/upload/${encodeURIComponent(uploadId)}`,
      { method: "DELETE" }
    ),
    cancelTransfer: (tid) => apiRequest(`/api/transfers/${encodeURIComponent(tid)}/cancel`, { method: "POST" }),
    mcpInfo: () => apiRequest("/api/mcp"),
    listFonts: () => apiRequest("/api/fonts"),
    getUpdateStatus: () => apiRequest("/api/update/status"),
    checkUpdate: () => apiRequest("/api/update/check", { method: "POST", body: JSON.stringify({}) }),
    ignoreUpdate: (version) => apiRequest("/api/update/ignore", {
      method: "POST",
      body: JSON.stringify({ version })
    }),
    installUpdate: () => apiRequest("/api/update/install", { method: "POST", body: JSON.stringify({}) }),
    cancelUpdate: () => apiRequest("/api/update/cancel", { method: "POST", body: JSON.stringify({}) })
  };
  function connectWs(onEvent, onOpen) {
    let socket = null;
    let attempt = 0;
    const open = () => {
      const proto = location.protocol === "https:" ? "wss:" : "ws:";
      const ws2 = new WebSocket(`${proto}//${location.host}/ws?token=${encodeURIComponent(resolveClientToken())}`);
      socket = ws2;
      ws2.addEventListener("open", () => {
        attempt = 0;
        onOpen?.();
      });
      ws2.addEventListener("message", (ev) => {
        try {
          onEvent(JSON.parse(String(ev.data)));
        } catch {
        }
      });
      ws2.addEventListener("close", () => {
        attempt += 1;
        window.setTimeout(open, Math.min(4e3, 400 * attempt));
      });
    };
    open();
    return {
      send(data) {
        if (socket && socket.readyState === WebSocket.OPEN) socket.send(data);
      },
      get readyState() {
        return socket?.readyState ?? WebSocket.CLOSED;
      }
    };
  }

  // src/renderer/session-logic.ts
  function seedBroadcastChecks(tabs2) {
    return tabs2.filter((tab) => !tab.closed && tab.kind === "ssh").map((tab) => tab.id);
  }
  function broadcastRecipients(activeId2, tabs2, checked, enabled) {
    const open = new Set(tabs2.filter((tab) => !tab.closed).map((tab) => tab.id));
    const ids = [];
    if (activeId2 && open.has(activeId2)) ids.push(activeId2);
    if (!enabled) return ids;
    const seen = new Set(ids);
    for (const id of checked) {
      if (!open.has(id) || seen.has(id)) continue;
      seen.add(id);
      ids.push(id);
    }
    return ids;
  }
  function planSessionOpen(hostId, tabs2, pending, intent) {
    if (pending) return { focusId: null, disposeId: null, wait: true };
    if (intent === "another") return { focusId: null, disposeId: null, wait: false };
    const live = tabs2.find((tab) => tab.hostId === hostId && !tab.closed);
    if (live) return { focusId: live.id, disposeId: null, wait: false };
    const stale = tabs2.find((tab) => tab.hostId === hostId && tab.closed);
    return { focusId: null, disposeId: stale?.id ?? null, wait: false };
  }
  function tabLabels(tabs2) {
    const totals = /* @__PURE__ */ new Map();
    for (const tab of tabs2) {
      if (!tab.hostId) continue;
      totals.set(tab.hostId, (totals.get(tab.hostId) ?? 0) + 1);
    }
    const seen = /* @__PURE__ */ new Map();
    const labels = /* @__PURE__ */ new Map();
    for (const tab of tabs2) {
      const total = tab.hostId ? totals.get(tab.hostId) ?? 1 : 1;
      if (!tab.hostId || total <= 1) {
        labels.set(tab.id, tab.alias);
        continue;
      }
      const index = (seen.get(tab.hostId) ?? 0) + 1;
      seen.set(tab.hostId, index);
      labels.set(tab.id, `${tab.alias} \xB7 ${index}`);
    }
    return labels;
  }
  function keystrokeRecipients(sourceId, tabs2, checked, enabled) {
    const source = tabs2.find((tab) => tab.id === sourceId);
    if (!source || source.closed) return [];
    return broadcastRecipients(sourceId, tabs2, checked, enabled);
  }
  function sessionOpenSteps(plan) {
    if (plan.wait) return [];
    if (plan.focusId) return ["focus"];
    const steps = ["reserve"];
    if (plan.disposeId) steps.push("dispose");
    steps.push("connect");
    return steps;
  }
  function claimSingleFlight(inFlight) {
    return !inFlight;
  }
  function shouldMeasureTerminal(viewActive, slotHidden) {
    return viewActive && !slotHidden;
  }
  function resizeIfChanged(previous, cols, rows) {
    if (cols < 30 || rows < 6) return null;
    if (previous && previous.cols === cols && previous.rows === rows) return null;
    return { cols, rows };
  }
  function editorWriteGuard(editingSession, activeSession, inFlight) {
    if (!editingSession) return "idle";
    if (inFlight) return "busy";
    if (!activeSession || activeSession !== editingSession) return "disconnected";
    return "write";
  }
  function acceptLiveMetrics(sessionId, activeId2, closed) {
    return Boolean(activeId2) && activeId2 === sessionId && !closed;
  }
  function isCurrentGeneration(ticket, latest) {
    return ticket > 0 && ticket === latest;
  }
  function historyEmptyText(query) {
    const q = query.trim();
    if (!q) return "\u8FD8\u6CA1\u6709\u547D\u4EE4\u5386\u53F2\u3002\u5728\u7EC8\u7AEF\u91CC\u56DE\u8F66\uFF0C\u6216\u8BA9 MCP \u6267\u884C\u547D\u4EE4\u540E\u4F1A\u51FA\u73B0\u5728\u8FD9\u91CC\u3002";
    return `\u6CA1\u6709\u5339\u914D\u300C${q}\u300D\u7684\u547D\u4EE4`;
  }
  function historyAfterFailedRefresh(haveList) {
    return haveList ? "keep" : "show-error";
  }
  function clearScreenInput() {
    return "\f";
  }
  function quickCommandInput(command, shell = "posix") {
    const text = command.replace(/[\r\n]+$/, "");
    if (!text.trim()) return "";
    if (shell === "powershell") return `\x1B[1;5H\x1B[1;5F${text}\r`;
    return `${text}
`;
  }
  var LINK_DOWN_NOTICE_GAP_MS = 4e3;
  function inputDelivery(haveRecipients, linkOpen) {
    if (!haveRecipients) return "no-terminal";
    if (!linkOpen) return "link-down";
    return "send";
  }
  function shouldNotifyLinkDown(lastNotifiedAt, now, gapMs = LINK_DOWN_NOTICE_GAP_MS) {
    if (lastNotifiedAt <= 0) return true;
    return now - lastNotifiedAt >= gapMs;
  }
  function settlePaste(alreadySettled, choice) {
    if (alreadySettled) return "ignore";
    return choice;
  }
  function pasteNeedsConfirm(text) {
    if (!text.includes("\n") && !text.includes("\r")) return false;
    return text.split(/\r?\n/).filter((line) => line.trim().length > 0).length > 1;
  }
  function nextFindIndex(current, count, forward) {
    if (count <= 0) return -1;
    if (current < 0) return forward ? 0 : count - 1;
    const step = forward ? 1 : -1;
    return (current + step + count) % count;
  }
  var DEFAULT_TERM_FONT = 'Consolas, "Cascadia Mono", "Courier New", monospace';
  var GENERIC_FONT_FAMILIES = /* @__PURE__ */ new Set(["monospace", "sans-serif", "serif", "system-ui", "ui-monospace"]);
  function resolveTermFont(raw) {
    const trimmed = (raw ?? "").trim();
    if (!trimmed || trimmed.length > 200 || /[\0\r\n;{}]/.test(trimmed)) {
      return DEFAULT_TERM_FONT;
    }
    const tokens = [];
    let buf = "";
    let quote = null;
    for (const ch of trimmed) {
      if (quote) {
        buf += ch;
        if (ch === quote) quote = null;
        continue;
      }
      if (ch === '"' || ch === "'") {
        quote = ch;
        buf += ch;
        continue;
      }
      if (ch === ",") {
        const part = buf.trim();
        if (part) tokens.push(part);
        buf = "";
        continue;
      }
      buf += ch;
    }
    const tail = buf.trim();
    if (tail) tokens.push(tail);
    if (tokens.length === 0) return DEFAULT_TERM_FONT;
    const formatted = tokens.map((part) => {
      if (part.startsWith('"') && part.endsWith('"') || part.startsWith("'") && part.endsWith("'")) {
        return part;
      }
      const lower = part.toLowerCase();
      if (GENERIC_FONT_FAMILIES.has(lower)) return lower;
      return /\s/.test(part) ? `"${part.replace(/"/g, "")}"` : part;
    });
    const hasGeneric = formatted.some((part) => GENERIC_FONT_FAMILIES.has(part.toLowerCase()));
    if (!hasGeneric) {
      const existing = new Set(formatted.map((part) => part.replace(/^["']|["']$/g, "").toLowerCase()));
      for (const fb of ["Consolas", '"Cascadia Mono"', "monospace"]) {
        if (!existing.has(fb.replace(/^["']|["']$/g, "").toLowerCase())) {
          formatted.push(fb);
        }
      }
    }
    return formatted.join(", ");
  }
  function filterFontOptions(fonts, rawInput, queryActive) {
    if (!queryActive) return fonts;
    const lastSegment = rawInput.split(",").pop() ?? "";
    const query = lastSegment.replace(/["']/g, "").trim().toLowerCase();
    if (!query) return fonts;
    return fonts.filter((name) => name.toLowerCase().includes(query));
  }
  function applyFontChoice(rawInput, chosen) {
    const idx = rawInput.lastIndexOf(",");
    if (idx < 0) return chosen;
    const prefix = rawInput.slice(0, idx).trim();
    return prefix ? `${prefix}, ${chosen}` : chosen;
  }
  function collectSnippetCategories(items) {
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const item of items) {
      const cat = item.category.trim();
      if (!cat) continue;
      const key = cat.toLowerCase();
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(cat);
    }
    return out;
  }
  function mergeSnippetCategories(existing, fallback = "\u5E38\u7528") {
    const out = collectSnippetCategories(existing.map((category) => ({ category })));
    const fb = fallback.trim();
    if (fb && !out.some((cat) => cat.toLowerCase() === fb.toLowerCase())) {
      out.unshift(fb);
    }
    return out;
  }
  function filterQuickOps(items, selectedCategory, rawQuery) {
    const catFilter = selectedCategory.trim().toLowerCase();
    const query = rawQuery.trim().toLowerCase();
    return items.filter((item) => {
      if (catFilter && item.category.trim().toLowerCase() !== catFilter) {
        return false;
      }
      if (!query) return true;
      return item.name.toLowerCase().includes(query) || item.category.toLowerCase().includes(query) || item.command.toLowerCase().includes(query);
    });
  }
  function resolveEffectiveGroupId(groupId, groups) {
    if (!groupId) return null;
    return groups.some((g) => g.id === groupId) ? groupId : null;
  }
  function hostsNeedingGroupMove(hostIds, hosts, targetGroupId, groups) {
    if (targetGroupId !== null && !groups.some((g) => g.id === targetGroupId)) return [];
    const byId = new Map(hosts.map((h) => [h.id, h]));
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const id of hostIds) {
      if (seen.has(id)) continue;
      const host = byId.get(id);
      if (!host) continue;
      if (resolveEffectiveGroupId(host.groupId, groups) !== targetGroupId) {
        seen.add(id);
        out.push(id);
      }
    }
    return out;
  }
  function computeHostSelection(params) {
    const { visibleIds, currentSelected, anchorId, clickedId, ctrlKey, shiftKey } = params;
    const visibleSet = new Set(visibleIds);
    const current = currentSelected.filter((id, idx) => visibleSet.has(id) && currentSelected.indexOf(id) === idx);
    if (shiftKey && anchorId && visibleSet.has(anchorId) && visibleSet.has(clickedId)) {
      const start = visibleIds.indexOf(anchorId);
      const end = visibleIds.indexOf(clickedId);
      const range = visibleIds.slice(Math.min(start, end), Math.max(start, end) + 1);
      if (ctrlKey) {
        const merged = new Set(current);
        for (const id of range) merged.add(id);
        return { selected: Array.from(merged), anchorId };
      }
      return { selected: range, anchorId };
    }
    if (ctrlKey) {
      const set = new Set(current);
      if (set.has(clickedId)) set.delete(clickedId);
      else if (visibleSet.has(clickedId)) set.add(clickedId);
      return { selected: Array.from(set), anchorId: clickedId };
    }
    return { selected: visibleSet.has(clickedId) ? [clickedId] : [], anchorId: clickedId };
  }
  function rectsIntersect(a, b) {
    return a.left <= b.right && a.right >= b.left && a.top <= b.bottom && a.bottom >= b.top;
  }
  function resolveBoxSelection(baseSelected, hitIds, additive) {
    const out = new Set(additive ? baseSelected : []);
    for (const id of hitIds) out.add(id);
    return Array.from(out);
  }
  var MAX_GROUP_DEPTH = 3;
  function normalizeGroupParents(groups) {
    const valid = new Set(groups.map((g) => g.id));
    const rawParent = /* @__PURE__ */ new Map();
    for (const g of groups) {
      const pid = g.parentId && g.parentId.trim() ? g.parentId.trim() : null;
      rawParent.set(g.id, pid && valid.has(pid) && pid !== g.id ? pid : null);
    }
    const normalized = /* @__PURE__ */ new Map();
    for (const g of groups) {
      let curr = rawParent.get(g.id) ?? null;
      const seen = /* @__PURE__ */ new Set([g.id]);
      let hasCycle = false;
      while (curr) {
        if (seen.has(curr)) {
          hasCycle = true;
          break;
        }
        seen.add(curr);
        curr = rawParent.get(curr) ?? null;
      }
      normalized.set(g.id, hasCycle ? null : rawParent.get(g.id) ?? null);
    }
    return normalized;
  }
  function sortGroupsByOrder(list) {
    return list.sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, "zh-CN"));
  }
  function buildGroupTree(groups) {
    const parentMap = normalizeGroupParents(groups);
    const childrenByParent = /* @__PURE__ */ new Map();
    for (const g of groups) {
      const pid = parentMap.get(g.id) ?? null;
      const bucket = childrenByParent.get(pid);
      if (bucket) bucket.push(g);
      else childrenByParent.set(pid, [g]);
    }
    const byId = /* @__PURE__ */ new Map();
    const flat = [];
    const build = (pid, depth) => {
      const list = sortGroupsByOrder(childrenByParent.get(pid) ?? []);
      return list.map((group) => {
        const prefix = depth > 0 ? `${"\u3000".repeat(depth)}\u2514 ` : "";
        flat.push({ group, parentId: pid, depth, label: `${prefix}${group.name}` });
        const node = {
          group,
          parentId: pid,
          depth,
          children: []
        };
        byId.set(group.id, node);
        node.children = build(group.id, depth + 1);
        return node;
      });
    };
    return { roots: build(null, 0), flat, byId };
  }
  function getGroupSubtreeIds(groupId, groups) {
    const { byId } = buildGroupTree(groups);
    const node = byId.get(groupId);
    if (!node) return [];
    const out = [];
    const walk = (n) => {
      out.push(n.group.id);
      for (const child of n.children) walk(child);
    };
    walk(node);
    return out;
  }
  function nodeSubtreeHeight(node) {
    if (node.children.length === 0) return 0;
    return 1 + Math.max(...node.children.map(nodeSubtreeHeight));
  }
  function canMoveGroupToParent(movedId, targetParentId, groups, maxDepth = MAX_GROUP_DEPTH) {
    const { byId } = buildGroupTree(groups);
    const movedNode = byId.get(movedId);
    if (!movedNode) return false;
    if (targetParentId === null) return true;
    if (targetParentId === movedId) return false;
    const parentNode = byId.get(targetParentId);
    if (!parentNode) return false;
    const descendants = new Set(getGroupSubtreeIds(movedId, groups));
    if (descendants.has(targetParentId)) return false;
    return parentNode.depth + 1 + nodeSubtreeHeight(movedNode) < maxDepth;
  }
  function computeGroupReorder(groups, movedId, targetId, position, maxDepth = MAX_GROUP_DEPTH) {
    const { roots, byId } = buildGroupTree(groups);
    const movedNode = byId.get(movedId);
    if (!movedNode) return null;
    if (targetId === null) {
      if (movedNode.parentId === null) return null;
      const ids = roots.map((n) => n.group.id).filter((id) => id !== movedId);
      ids.push(movedId);
      return { ids, parentId: null };
    }
    if (movedId === targetId) return null;
    const targetNode = byId.get(targetId);
    if (!targetNode) return null;
    if (position === "into") {
      if (!canMoveGroupToParent(movedId, targetId, groups, maxDepth)) return null;
      if (movedNode.parentId === targetId) return null;
      const ids = targetNode.children.map((n) => n.group.id).filter((id) => id !== movedId);
      ids.push(movedId);
      return { ids, parentId: targetId };
    }
    const nextParentId = targetNode.parentId;
    if (!canMoveGroupToParent(movedId, nextParentId, groups, maxDepth)) return null;
    const siblingNodes = nextParentId ? byId.get(nextParentId)?.children ?? [] : roots;
    const currentSiblings = siblingNodes.map((n) => n.group.id);
    const withoutMoved = currentSiblings.filter((id) => id !== movedId);
    const idx = withoutMoved.indexOf(targetId);
    if (idx < 0) return null;
    const insertAt = position === "before" ? idx : idx + 1;
    withoutMoved.splice(insertAt, 0, movedId);
    if (movedNode.parentId === nextParentId && withoutMoved.length === currentSiblings.length && withoutMoved.every((id, i) => id === currentSiblings[i])) {
      return null;
    }
    return { ids: withoutMoved, parentId: nextParentId };
  }
  function computeGroupSearchAutoExpand(groups, directMatchingGroupIds) {
    const parentMap = normalizeGroupParents(groups);
    const expanded = /* @__PURE__ */ new Set();
    for (const gid of directMatchingGroupIds) {
      let curr = gid;
      const seen = /* @__PURE__ */ new Set();
      while (curr && !seen.has(curr)) {
        seen.add(curr);
        expanded.add(curr);
        curr = parentMap.get(curr) ?? null;
      }
    }
    return expanded;
  }
  function sanitizeCollapsedKeys(raw, validGroupIds) {
    if (!Array.isArray(raw)) return [];
    const seen = /* @__PURE__ */ new Set();
    const out = [];
    for (const item of raw) {
      if (typeof item !== "string") continue;
      if (item !== "__none__" && !validGroupIds.has(item)) continue;
      if (seen.has(item)) continue;
      seen.add(item);
      out.push(item);
    }
    return out;
  }

  // src/renderer/host-tree.ts
  var HOST_DRAG_MIME = "application/x-tianshell-host-ids";
  var GROUP_DRAG_MIME = "application/x-tianshell-group-id";
  var COLLAPSED_STORAGE_KEY = "tianshell.hostTree.collapsed.v1";
  var UNGROUP_KEY = "__none__";
  var MARQUEE_THRESHOLD_PX = 4;
  var UNGROUP_DROP_DEFAULT_TEXT = "\u62D6\u5230\u6B64\u5904\u79FB\u56DE\u300C\u672A\u5206\u7EC4\u4E3B\u673A\u300D";
  var ROOT_GROUP_DROP_DEFAULT_TEXT = "\u62D6\u5230\u6B64\u5904\u79FB\u56DE\u9876\u7EA7\u5206\u7EC4";
  var BATCH_CONNECT_CONFIRM_THRESHOLD = 5;
  var HostTreeController = class {
    constructor(deps) {
      this.deps = deps;
      this.loadCollapsedState();
      this.bindEvents();
    }
    hosts = [];
    groups = [];
    editingHost = null;
    collapsed = /* @__PURE__ */ new Set();
    selectedHostIds = /* @__PURE__ */ new Set();
    selectionAnchorId = null;
    visibleHostIds = [];
    draggingHostIds = [];
    draggingGroupId = null;
    activeDropEl = null;
    activeGroupDrop = null;
    movingHostIds = /* @__PURE__ */ new Set();
    dragBadgeEl = null;
    isBoxSelecting = false;
    boxSelectMode = false;
    suppressNextClick = false;
    cleanupMarquee = null;
    submenuTriggerEl = null;
    loadCollapsedState() {
      try {
        const raw = window.localStorage.getItem(COLLAPSED_STORAGE_KEY);
        if (!raw) return;
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          for (const item of parsed) {
            if (typeof item === "string" && item) this.collapsed.add(item);
          }
        }
      } catch {
      }
    }
    saveCollapsedState() {
      try {
        window.localStorage.setItem(COLLAPSED_STORAGE_KEY, JSON.stringify(Array.from(this.collapsed)));
      } catch {
      }
    }
    pruneCollapsedState() {
      const validGroupIds = new Set(this.groups.map((g) => g.id));
      const cleaned = sanitizeCollapsedKeys(Array.from(this.collapsed), validGroupIds);
      if (cleaned.length !== this.collapsed.size) {
        this.collapsed.clear();
        for (const k of cleaned) this.collapsed.add(k);
        this.saveCollapsedState();
      }
    }
    expandAllGroups() {
      if (this.collapsed.size === 0) return;
      this.collapsed.clear();
      this.saveCollapsedState();
      this.render();
    }
    collapseAllGroups() {
      for (const g of this.groups) this.collapsed.add(g.id);
      this.collapsed.add(UNGROUP_KEY);
      this.saveCollapsedState();
      this.render();
    }
    async refresh() {
      const res = await webApi.getHosts();
      this.hosts = res.hosts;
      this.groups = res.groups;
      this.pruneCollapsedState();
      document.getElementById("data-dir").textContent = res.dataDir;
      this.render();
    }
    /** 外部同步当前选中主机（如切换标签页或新开 SSH 时），保持单选高亮一致。 */
    setSelection(hostIds, anchorId = null) {
      this.applySelection(hostIds, anchorId ?? hostIds[hostIds.length - 1] ?? null);
    }
    getSelectedHostIds() {
      return Array.from(this.selectedHostIds);
    }
    applySelection(hostIds, anchorId) {
      const validIds = new Set(this.hosts.map((h) => h.id));
      this.selectedHostIds.clear();
      for (const id of hostIds) {
        if (validIds.has(id)) this.selectedHostIds.add(id);
      }
      this.selectionAnchorId = anchorId && validIds.has(anchorId) ? anchorId : null;
      this.syncSelectionDom();
      const list = Array.from(this.selectedHostIds);
      const primary = this.selectionAnchorId && this.selectedHostIds.has(this.selectionAnchorId) ? this.selectionAnchorId : list[list.length - 1] ?? null;
      this.deps.onSelectionChange?.(list, primary);
      this.deps.onSelectHost?.(primary);
    }
    syncSelectionDom() {
      document.querySelectorAll("#host-tree .host-item").forEach((el) => {
        const id = el.dataset.hostId ?? "";
        const selected = Boolean(id && this.selectedHostIds.has(id));
        el.classList.toggle("selected", selected);
        el.setAttribute("aria-selected", selected ? "true" : "false");
      });
      const bar = document.getElementById("host-selection-bar");
      const countEl = document.getElementById("host-selection-count");
      const count = this.selectedHostIds.size;
      if (bar && countEl) {
        bar.classList.toggle("hidden", count <= 1);
        if (count > 1) {
          countEl.textContent = `\u5DF2\u9009 ${count} \u53F0`;
        }
      }
    }
    render() {
      this.closeContextMenus();
      const q = document.getElementById("filter").value.trim().toLowerCase();
      const tree = document.getElementById("host-tree");
      tree.textContent = "";
      this.activeDropEl = null;
      this.activeGroupDrop = null;
      this.visibleHostIds = [];
      const validHostIds = new Set(this.hosts.map((h) => h.id));
      const canDragHost = this.groups.length > 0;
      this.draggingHostIds = canDragHost ? this.draggingHostIds.filter((id) => validHostIds.has(id)) : [];
      const { roots, byId } = buildGroupTree(this.groups);
      if (this.draggingGroupId && !byId.has(this.draggingGroupId)) {
        this.draggingGroupId = null;
      }
      const draggingSubgroup = Boolean(this.draggingGroupId && byId.get(this.draggingGroupId)?.parentId);
      tree.classList.toggle("is-dragging-host", this.draggingHostIds.length > 0);
      tree.classList.toggle("is-dragging-subgroup", draggingSubgroup);
      if (!q && this.hosts.length === 0 && this.groups.length === 0) {
        const note = document.createElement("p");
        note.className = "tree-empty";
        note.textContent = "\u8FD8\u6CA1\u6709\u4E3B\u673A\u3002\u7528\u300C+ \u4E3B\u673A\u300D\u6DFB\u52A0\uFF0C\u5217\u8868\u4F1A\u8DDF\u7740\u53D8\u3002";
        tree.appendChild(note);
        this.applySelection([], null);
        return;
      }
      const activeIds = this.deps.getActiveHostIds?.() ?? /* @__PURE__ */ new Set();
      const filtered = this.hosts.filter(
        (h) => !q || h.alias.toLowerCase().includes(q) || h.host.toLowerCase().includes(q) || (h.tags ?? []).some((t) => t.toLowerCase().includes(q))
      );
      const directHostsByGroup = /* @__PURE__ */ new Map();
      for (const h of filtered) {
        const key = resolveEffectiveGroupId(h.groupId, this.groups);
        const list = directHostsByGroup.get(key);
        if (list) list.push(h);
        else directHostsByGroup.set(key, [h]);
      }
      const autoExpand = q ? computeGroupSearchAutoExpand(
        this.groups,
        Array.from(directHostsByGroup.keys()).filter((k) => k !== null)
      ) : /* @__PURE__ */ new Set();
      const subtreeHostIds = (node) => {
        const ids = (directHostsByGroup.get(node.group.id) ?? []).map((h) => h.id);
        for (const child of node.children) {
          ids.push(...subtreeHostIds(child));
        }
        return ids;
      };
      const renderGroupNode = (node) => {
        const allIds = subtreeHostIds(node);
        if (q && allIds.length === 0) return null;
        const directHosts = directHostsByGroup.get(node.group.id) ?? [];
        const onlineCount = allIds.filter((id) => activeIds.has(id)).length;
        const isExpanded = q ? autoExpand.has(node.group.id) : !this.collapsed.has(node.group.id);
        const section = document.createElement("section");
        section.className = `group-section group-depth-${node.depth}`;
        section.dataset.groupId = node.group.id;
        this.bindSectionHostDrop(section, node.group.id);
        const hdr = this.buildGroupHeader({
          id: node.group.id,
          title: node.group.name,
          depth: node.depth,
          expanded: isExpanded,
          totalCount: allIds.length,
          onlineCount,
          subtreeHostIds: allIds,
          directHostCount: directHosts.length,
          childGroupCount: node.children.length
        });
        section.appendChild(hdr);
        if (isExpanded && (directHosts.length > 0 || node.children.length > 0)) {
          const childrenWrap = document.createElement("div");
          childrenWrap.className = "group-children";
          for (const h of directHosts) {
            this.visibleHostIds.push(h.id);
            childrenWrap.appendChild(this.renderHostRow(h, activeIds));
          }
          for (const child of node.children) {
            const childEl = renderGroupNode(child);
            if (childEl) {
              childEl.classList.add("is-nested-group");
              childrenWrap.appendChild(childEl);
            }
          }
          section.appendChild(childrenWrap);
        }
        return section;
      };
      for (const root of roots) {
        const el = renderGroupNode(root);
        if (el) tree.appendChild(el);
      }
      const ungroupedHosts = directHostsByGroup.get(null) ?? [];
      const showUngrouped = ungroupedHosts.length > 0 || this.groups.length === 0;
      if (showUngrouped && (!q || ungroupedHosts.length > 0)) {
        const section = document.createElement("section");
        section.className = "group-section group-depth-0";
        section.dataset.groupId = "";
        this.bindSectionHostDrop(section, null);
        const isExpanded = q ? true : !this.collapsed.has(UNGROUP_KEY);
        const ungroupedIds = ungroupedHosts.map((h) => h.id);
        const onlineCount = ungroupedIds.filter((id) => activeIds.has(id)).length;
        section.appendChild(this.buildGroupHeader({
          id: null,
          title: "\u672A\u5206\u7EC4\u4E3B\u673A",
          depth: 0,
          expanded: isExpanded,
          totalCount: ungroupedHosts.length,
          onlineCount,
          subtreeHostIds: ungroupedIds,
          directHostCount: ungroupedHosts.length,
          childGroupCount: 0
        }));
        if (isExpanded) {
          for (const h of ungroupedHosts) {
            this.visibleHostIds.push(h.id);
            section.appendChild(this.renderHostRow(h, activeIds));
          }
        }
        tree.appendChild(section);
      }
      if (canDragHost && !showUngrouped) {
        const ungroupZone = document.createElement("div");
        ungroupZone.className = "group-drop-ungroup host-ungroup-zone";
        ungroupZone.dataset.groupId = "";
        ungroupZone.textContent = UNGROUP_DROP_DEFAULT_TEXT;
        this.bindSectionHostDrop(ungroupZone, null);
        tree.appendChild(ungroupZone);
      }
      if (this.groups.some((g) => Boolean(g.parentId))) {
        const rootZone = document.createElement("div");
        rootZone.className = "group-drop-ungroup group-root-zone";
        rootZone.textContent = ROOT_GROUP_DROP_DEFAULT_TEXT;
        this.bindRootGroupDrop(rootZone);
        tree.appendChild(rootZone);
      }
      if (q && this.visibleHostIds.length === 0) {
        const note = document.createElement("p");
        note.className = "tree-empty";
        note.textContent = `\u6CA1\u6709\u5339\u914D\u300C${q}\u300D\u7684\u4E3B\u673A\u3002`;
        tree.appendChild(note);
      }
      const visible = new Set(this.visibleHostIds);
      const selected = Array.from(this.selectedHostIds).filter((id) => visible.has(id));
      const anchor = this.selectionAnchorId && visible.has(this.selectionAnchorId) ? this.selectionAnchorId : null;
      if (selected.length !== this.selectedHostIds.size || anchor !== this.selectionAnchorId) {
        this.applySelection(selected, anchor);
      } else {
        this.syncSelectionDom();
      }
    }
    buildGroupHeader(meta) {
      const key = meta.id ?? UNGROUP_KEY;
      const hdr = document.createElement("div");
      hdr.className = "group-hdr";
      if (meta.id) {
        hdr.classList.add("draggable-group");
        hdr.draggable = true;
        if (this.draggingGroupId === meta.id) hdr.classList.add("dragging-group");
        this.bindGroupDragAndDrop(hdr, meta.id);
      }
      const toggle = document.createElement("span");
      toggle.className = "group-toggle";
      toggle.setAttribute("role", "button");
      toggle.setAttribute("tabindex", "0");
      toggle.setAttribute("aria-expanded", meta.expanded ? "true" : "false");
      const arrow = document.createElement("span");
      arrow.textContent = meta.expanded ? "\u25BE" : "\u25B8";
      const titleText = document.createElement("span");
      titleText.className = "group-title-text";
      titleText.textContent = meta.title;
      const count = document.createElement("span");
      count.className = "group-count";
      if (meta.onlineCount > 0) {
        const online = document.createElement("span");
        online.className = "group-count-online";
        online.textContent = String(meta.onlineCount);
        count.append("(", online, `/${meta.totalCount})`);
        count.title = `\u5728\u7EBF ${meta.onlineCount} / \u5171 ${meta.totalCount} \u53F0\u4E3B\u673A`;
      } else {
        count.textContent = `(${meta.totalCount})`;
      }
      toggle.append(arrow, titleText, count);
      const doToggle = () => {
        if (this.collapsed.has(key)) this.collapsed.delete(key);
        else this.collapsed.add(key);
        this.saveCollapsedState();
        this.render();
      };
      toggle.addEventListener("click", doToggle);
      toggle.addEventListener("keydown", (e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          doToggle();
        }
      });
      hdr.appendChild(toggle);
      if (meta.id) {
        const groupId = meta.id;
        const currentName = meta.title;
        const groupOps = document.createElement("span");
        groupOps.className = "group-ops";
        const rename = document.createElement("button");
        rename.type = "button";
        rename.className = "group-rename";
        rename.textContent = "\u91CD\u547D\u540D";
        rename.setAttribute("aria-label", `\u91CD\u547D\u540D\u5206\u7EC4 ${meta.title}`);
        rename.addEventListener("click", (event) => {
          event.stopPropagation();
          void this.renameGroup(groupId, currentName);
        });
        const delGroup = document.createElement("button");
        delGroup.type = "button";
        delGroup.className = "group-delete danger";
        delGroup.textContent = "\u5220\u9664";
        delGroup.setAttribute("aria-label", `\u5220\u9664\u5206\u7EC4 ${meta.title}`);
        delGroup.addEventListener("click", (event) => {
          event.stopPropagation();
          void this.deleteGroup(groupId, currentName, meta.directHostCount, meta.childGroupCount);
        });
        groupOps.append(rename, delGroup);
        hdr.appendChild(groupOps);
      }
      const dropHint = document.createElement("span");
      dropHint.className = "group-drop-hint";
      dropHint.setAttribute("aria-hidden", "true");
      dropHint.textContent = meta.id ? "\u79FB\u81F3\u6B64\u5206\u7EC4" : "\u79FB\u51FA\u5206\u7EC4";
      hdr.appendChild(dropHint);
      hdr.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        this.openGroupContextMenu(e.clientX, e.clientY, meta);
      });
      return hdr;
    }
    renderHostRow(h, activeIds) {
      const item = document.createElement("div");
      item.className = "host-item";
      item.id = `host-${h.id}`;
      item.dataset.hostId = h.id;
      const canDrag = this.groups.length > 0;
      item.draggable = canDrag;
      if (canDrag) item.classList.add("draggable");
      if (this.draggingHostIds.includes(h.id)) item.classList.add("dragging");
      item.addEventListener("dragstart", (e) => {
        const target = e.target;
        if (e.altKey || this.isBoxSelecting || this.groups.length === 0 || target?.closest(".host-actions, button")) {
          e.preventDefault();
          return;
        }
        if (this.boxSelectMode && !this.selectedHostIds.has(h.id)) {
          e.preventDefault();
          return;
        }
        e.stopPropagation();
        this.closeContextMenus();
        if (!this.selectedHostIds.has(h.id)) {
          this.applySelection([h.id], h.id);
        }
        const visibleDrag = this.visibleHostIds.filter((id) => this.selectedHostIds.has(id));
        this.draggingHostIds = visibleDrag.includes(h.id) ? visibleDrag : [h.id];
        for (const id of this.draggingHostIds) {
          document.getElementById(`host-${id}`)?.classList.add("dragging");
        }
        document.getElementById("host-tree")?.classList.add("is-dragging-host");
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData(HOST_DRAG_MIME, JSON.stringify(this.draggingHostIds));
          if (this.draggingHostIds.length > 1) {
            this.showDragBadge(e.dataTransfer, `\u79FB\u52A8 ${this.draggingHostIds.length} \u53F0\u4E3B\u673A`);
          }
        }
      });
      item.addEventListener("dragend", () => this.clearDragState());
      const ui = this.deps.getHostUi?.(h.id);
      const isOnline = activeIds.has(h.id);
      const isSelected = this.selectedHostIds.has(h.id);
      if (isSelected) item.classList.add("selected");
      if (ui?.connecting) item.classList.add("connecting");
      if (ui?.error) item.classList.add("failed");
      item.setAttribute("aria-selected", isSelected ? "true" : "false");
      const left = document.createElement("div");
      left.className = "host-info";
      const alias = document.createElement("div");
      alias.className = "host-alias";
      if (isOnline) {
        const dot = document.createElement("span");
        dot.className = "online-dot";
        dot.title = "\u5728\u7EBF\u6D3B\u8DC3\u8FDE\u63A5\u4E2D";
        alias.appendChild(dot);
      }
      const aliasText = document.createTextNode(`${h.jumpHostId ? "\u{1F500} " : ""}${h.alias}`);
      alias.appendChild(aliasText);
      const aiBadge = resolveHostAiBadge(h.tags);
      if (aiBadge) {
        const badge = document.createElement("span");
        badge.className = `host-ai-badge ${aiBadge.cls}`;
        badge.textContent = aiBadge.label;
        badge.title = aiBadge.title;
        alias.appendChild(badge);
      }
      const meta = document.createElement("div");
      meta.className = "host-meta mono";
      meta.textContent = `${h.username}@${h.host}:${h.port}`;
      left.append(alias, meta);
      if (ui?.error) {
        const err = document.createElement("div");
        err.className = "host-error";
        err.textContent = ui.error;
        left.append(err);
      }
      const ops = document.createElement("div");
      ops.className = "host-actions";
      const connectBtn = document.createElement("button");
      connectBtn.type = "button";
      connectBtn.className = "host-connect-btn";
      if (ui?.cancelling) {
        connectBtn.textContent = "\u53D6\u6D88\u4E2D";
        connectBtn.disabled = true;
      } else if (ui?.connecting) {
        connectBtn.textContent = "\u53D6\u6D88";
        connectBtn.title = "\u53D6\u6D88\u8FD9\u6B21\u8FDE\u63A5";
        connectBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.deps.onCancelConnect?.(h.id);
        });
      } else if (isOnline) {
        connectBtn.textContent = "\u5207\u6362";
        connectBtn.title = "\u5207\u5230\u8FD9\u53F0\u4E3B\u673A\u5DF2\u7ECF\u6253\u5F00\u7684\u4F1A\u8BDD";
        connectBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.deps.onOpenHost(h.id);
        });
      } else {
        connectBtn.textContent = "\u8FDE\u63A5";
        connectBtn.title = "\u8FDE\u63A5\u6B64\u8FDC\u7A0B\u4E3B\u673A";
        connectBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          this.deps.onOpenHost(h.id);
        });
      }
      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "host-btn-icon";
      editBtn.textContent = "\u270F\uFE0F";
      editBtn.title = "\u7F16\u8F91\u4E3B\u673A\u914D\u7F6E";
      editBtn.setAttribute("aria-label", "\u7F16\u8F91\u4E3B\u673A");
      editBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        this.openModal(h);
      });
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "host-btn-icon";
      delBtn.textContent = "\u{1F5D1}\uFE0F";
      delBtn.title = "\u5220\u9664\u4E3B\u673A";
      delBtn.setAttribute("aria-label", `\u5220\u9664\u4E3B\u673A ${h.alias}`);
      delBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        void this.deleteHostsWithConfirm([h.id]);
      });
      ops.append(connectBtn);
      if (isOnline && !ui?.connecting) {
        const again = document.createElement("button");
        again.type = "button";
        again.className = "host-again-btn";
        again.textContent = "\u518D\u5F00";
        again.title = "\u518D\u5F00\u4E00\u4E2A SSH \u4F1A\u8BDD\uFF0C\u5F53\u524D\u6807\u7B7E\u4FDD\u7559";
        again.setAttribute("aria-label", `\u518D\u5F00\u4E00\u4E2A\u5230 ${h.alias} \u7684\u4F1A\u8BDD`);
        again.addEventListener("click", (e) => {
          e.stopPropagation();
          this.deps.onOpenAnother(h.id);
        });
        ops.append(again);
      }
      ops.append(editBtn, delBtn);
      item.append(left, ops);
      item.addEventListener("click", (event) => {
        if (event.target?.closest(".host-actions, button")) return;
        document.getElementById("host-tree")?.focus({ preventScroll: true });
        const next = computeHostSelection({
          visibleIds: this.visibleHostIds,
          currentSelected: Array.from(this.selectedHostIds),
          anchorId: this.selectionAnchorId,
          clickedId: h.id,
          ctrlKey: event.ctrlKey || event.metaKey,
          shiftKey: event.shiftKey
        });
        this.applySelection(next.selected, next.anchorId);
      });
      item.addEventListener("dblclick", (event) => {
        if (event.ctrlKey || event.metaKey) return;
        if (event.target?.closest(".host-actions, button")) return;
        if (event.shiftKey) this.deps.onOpenAnother(h.id);
        else this.deps.onOpenHost(h.id);
      });
      item.addEventListener("contextmenu", (e) => {
        e.preventDefault();
        e.stopPropagation();
        if (!this.selectedHostIds.has(h.id)) {
          this.applySelection([h.id], h.id);
        }
        const targetIds = this.visibleHostIds.filter((id) => this.selectedHostIds.has(id));
        this.openHostContextMenu(e.clientX, e.clientY, targetIds.length > 0 ? targetIds : [h.id]);
      });
      return item;
    }
    openModal(host, defaultGroupId) {
      this.editingHost = host;
      const dlg = document.getElementById("host-dialog");
      document.getElementById("dialog-title").textContent = host ? `\u7F16\u8F91 ${host.alias}` : "\u6DFB\u52A0\u4E3B\u673A";
      const { flat } = buildGroupTree(this.groups);
      this.fillSelect("field-group", "\u9ED8\u8BA4\u672A\u5206\u7EC4", flat.map((item) => ({ value: item.group.id, label: item.label })));
      this.fillSelect(
        "field-jump",
        "\u76F4\u8FDE (\u65E0\u8DF3\u677F\u673A)",
        this.hosts.filter((c) => !host || c.id !== host.id).map((c) => ({ value: c.id, label: `${c.alias} (${c.host})` }))
      );
      document.getElementById("field-alias").value = host?.alias ?? "";
      document.getElementById("field-host").value = host?.host ?? "";
      document.getElementById("field-port").value = String(host?.port ?? 22);
      document.getElementById("field-user").value = host?.username ?? "";
      const initialGroupId = host ? host.groupId ?? "" : defaultGroupId ?? "";
      document.getElementById("field-group").value = initialGroupId;
      document.getElementById("field-jump").value = host?.jumpHostId ?? "";
      document.getElementById("field-tags").value = (host?.tags ?? []).join(", ");
      document.getElementById("field-notes").value = host?.notes ?? "";
      const password = document.getElementById("field-password");
      const key = document.getElementById("field-key");
      const phrase = document.getElementById("field-passphrase");
      password.value = "";
      key.value = "";
      phrase.value = "";
      const pick = document.getElementById("pick-key-file");
      if (pick) pick.value = "";
      document.getElementById("field-clear-fp").checked = false;
      password.placeholder = host?.authType === "password" ? "\u7559\u7A7A\u5219\u7EE7\u7EED\u4F7F\u7528\u5DF2\u4FDD\u5B58\u7684\u5BC6\u7801" : "\u767B\u5F55\u5BC6\u7801";
      key.placeholder = host?.authType === "privateKey" ? "\u7559\u7A7A\u5219\u7EE7\u7EED\u4F7F\u7528\u5DF2\u4FDD\u5B58\u7684\u79C1\u94A5" : "\u7C98\u8D34 OpenSSH ed25519\u3001PKCS#8 \u6216 PEM \u79C1\u94A5\u3002\u52A0\u5BC6\u79C1\u94A5\u8BF7\u586B\u5199\u4E0B\u9762\u7684\u53E3\u4EE4";
      phrase.placeholder = host?.hasPassphrase ? "\u7559\u7A7A\u5219\u7EE7\u7EED\u4F7F\u7528\u5DF2\u4FDD\u5B58\u7684\u53E3\u4EE4" : "\u79C1\u94A5\u53E3\u4EE4\uFF0C\u6CA1\u6709\u5C31\u7559\u7A7A";
      this.fillSudo(host);
      this.setAuth(host?.authType ?? "password");
      document.getElementById("form-error").textContent = "";
      document.getElementById("clear-fp-row")?.classList.toggle("hidden", !host?.fingerprint);
      dlg.showModal();
    }
    /** 每次打开都重置敏感输入，防止上一台主机的授权沿用到下一台。 */
    fillSudo(host) {
      sudoInput("sudo-user").value = host?.sudoUsername ?? "";
      const password = sudoInput("sudo-password");
      password.value = "";
      password.disabled = false;
      password.placeholder = host?.hasSudoPassword ? "\u7559\u7A7A\u4FDD\u7559\u5DF2\u4FDD\u5B58\u7684\u5BC6\u7801" : "\u9ED8\u8BA4\u4F7F\u7528\u767B\u5F55\u5BC6\u7801";
      sudoInput("clear-sudo").checked = false;
      document.getElementById("clear-sudo-row")?.classList.toggle("hidden", !host?.hasSudoPassword);
      sudoInput("auto-sudo").checked = host?.autoSudo ?? true;
      sudoInput("read-credentials").checked = host?.allowCredentialRead ?? false;
      sudoInput("read-credentials").disabled = !window.__TIANSHELL_DESKTOP__;
    }
    setAuth(auth) {
      document.querySelectorAll('input[name="auth"]').forEach((radio) => {
        radio.checked = radio.value === auth;
      });
      document.getElementById("password-field")?.classList.toggle("hidden", auth === "privateKey");
      document.getElementById("key-field")?.classList.toggle("hidden", auth !== "privateKey");
    }
    fillSelect(id, defaultLabel, opts) {
      const sel = document.getElementById(id);
      sel.textContent = "";
      const def = document.createElement("option");
      def.value = "";
      def.textContent = defaultLabel;
      sel.appendChild(def);
      for (const o of opts) {
        const el = document.createElement("option");
        el.value = o.value;
        el.textContent = o.label;
        sel.appendChild(el);
      }
    }
    showDragBadge(dt, label) {
      this.dragBadgeEl?.remove();
      const badge = document.createElement("div");
      badge.className = "host-drag-badge";
      badge.textContent = label;
      document.body.appendChild(badge);
      this.dragBadgeEl = badge;
      dt.setDragImage(badge, 14, 14);
      window.setTimeout(() => {
        if (this.dragBadgeEl === badge) {
          badge.remove();
          this.dragBadgeEl = null;
        }
      }, 0);
    }
    setDropTarget(el, hintText) {
      if (this.activeDropEl && this.activeDropEl !== el) {
        this.resetDropElText(this.activeDropEl);
        this.activeDropEl.classList.remove("drop-target");
      }
      this.activeDropEl = el;
      if (el) {
        el.classList.add("drop-target");
        if (hintText !== void 0) {
          if (el.classList.contains("group-drop-ungroup")) {
            el.textContent = hintText;
          } else {
            const hint = el.querySelector(":scope > .group-hdr > .group-drop-hint");
            if (hint) hint.textContent = hintText;
          }
        }
      }
    }
    setGroupDropIndicator(el, position, hintText) {
      if (this.activeGroupDrop && (this.activeGroupDrop.el !== el || this.activeGroupDrop.position !== position)) {
        this.clearGroupDropClasses(this.activeGroupDrop.el);
        this.activeGroupDrop = null;
      }
      if (!el || !position) return;
      el.classList.remove("drop-before", "drop-after", "drop-into", "drop-target");
      if (el.classList.contains("group-root-zone")) {
        el.classList.add("drop-target");
      } else {
        el.classList.add(`drop-${position}`);
        if (position === "into" && hintText) {
          const hint = el.querySelector(".group-drop-hint");
          if (hint) hint.textContent = hintText;
        }
      }
      this.activeGroupDrop = { el, position };
    }
    clearGroupDropClasses(el) {
      el.classList.remove("drop-before", "drop-after", "drop-into", "drop-target");
      if (el.classList.contains("group-root-zone")) {
        el.textContent = ROOT_GROUP_DROP_DEFAULT_TEXT;
      } else {
        const hint = el.querySelector(".group-drop-hint");
        const sec = el.closest(".group-section");
        if (hint) hint.textContent = sec?.dataset.groupId ? "\u79FB\u81F3\u6B64\u5206\u7EC4" : "\u79FB\u51FA\u5206\u7EC4";
      }
    }
    resetDropElText(el) {
      if (el.classList.contains("group-root-zone")) {
        el.textContent = ROOT_GROUP_DROP_DEFAULT_TEXT;
      } else if (el.classList.contains("group-drop-ungroup")) {
        el.textContent = UNGROUP_DROP_DEFAULT_TEXT;
      } else {
        const hint = el.querySelector(":scope > .group-hdr > .group-drop-hint");
        if (hint) hint.textContent = el.dataset.groupId ? "\u79FB\u81F3\u6B64\u5206\u7EC4" : "\u79FB\u51FA\u5206\u7EC4";
      }
    }
    clearDragState() {
      this.draggingHostIds = [];
      this.draggingGroupId = null;
      this.setDropTarget(null);
      this.setGroupDropIndicator(null, null);
      this.dragBadgeEl?.remove();
      this.dragBadgeEl = null;
      const tree = document.getElementById("host-tree");
      tree?.classList.remove("is-dragging-host", "is-dragging-subgroup");
      document.querySelectorAll(".host-item.dragging").forEach((el) => el.classList.remove("dragging"));
      document.querySelectorAll(".group-hdr.dragging-group").forEach((el) => el.classList.remove("dragging-group"));
    }
    parseDroppedHostIds(e) {
      if (this.draggingHostIds.length > 0) return this.draggingHostIds.slice();
      const raw = e.dataTransfer?.getData(HOST_DRAG_MIME);
      if (!raw) return [];
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed.filter((id) => typeof id === "string" && Boolean(id));
      } catch {
      }
      return [];
    }
    bindSectionHostDrop(el, targetGroupId) {
      const getPending = () => hostsNeedingGroupMove(this.draggingHostIds, this.hosts, targetGroupId, this.groups);
      const buildHint = (count) => {
        if (el.classList.contains("group-drop-ungroup")) {
          return count > 1 ? `\u79FB\u51FA ${count} \u53F0\u81F3\u300C\u672A\u5206\u7EC4\u4E3B\u673A\u300D` : UNGROUP_DROP_DEFAULT_TEXT;
        }
        if (targetGroupId) return count > 1 ? `\u79FB\u5165 ${count} \u53F0` : "\u79FB\u81F3\u6B64\u5206\u7EC4";
        return count > 1 ? `\u79FB\u51FA ${count} \u53F0` : "\u79FB\u51FA\u5206\u7EC4";
      };
      el.addEventListener("dragenter", (e) => {
        if (this.draggingHostIds.length === 0) return;
        const pending = getPending();
        if (pending.length === 0) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
        this.setDropTarget(el, buildHint(pending.length));
      });
      el.addEventListener("dragover", (e) => {
        if (this.draggingHostIds.length === 0) return;
        const pending = getPending();
        if (pending.length === 0) {
          if (this.activeDropEl === el) this.setDropTarget(null);
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
        this.setDropTarget(el, buildHint(pending.length));
      });
      el.addEventListener("dragleave", (e) => {
        if (e.relatedTarget instanceof Node && el.contains(e.relatedTarget)) return;
        if (this.activeDropEl === el) this.setDropTarget(null);
      });
      el.addEventListener("drop", (e) => {
        if (this.draggingGroupId) return;
        const hostIds = this.parseDroppedHostIds(e);
        if (hostIds.length === 0) return;
        e.preventDefault();
        e.stopPropagation();
        this.clearDragState();
        void this.moveHostsToGroup(hostIds, targetGroupId);
      });
    }
    bindGroupDragAndDrop(hdr, groupId) {
      hdr.addEventListener("dragstart", (e) => {
        const target = e.target;
        if (e.altKey || this.isBoxSelecting || target?.closest(".group-ops, button")) {
          e.preventDefault();
          return;
        }
        e.stopPropagation();
        this.closeContextMenus();
        this.draggingGroupId = groupId;
        hdr.classList.add("dragging-group");
        const group = this.groups.find((g) => g.id === groupId);
        if (group?.parentId) {
          document.getElementById("host-tree")?.classList.add("is-dragging-subgroup");
        }
        if (e.dataTransfer) {
          e.dataTransfer.effectAllowed = "move";
          e.dataTransfer.setData(GROUP_DRAG_MIME, groupId);
          if (group) this.showDragBadge(e.dataTransfer, `\u79FB\u52A8\u5206\u7EC4\u300C${group.name}\u300D`);
        }
      });
      hdr.addEventListener("dragend", () => this.clearDragState());
      const resolvePos = (e) => {
        const rect = hdr.getBoundingClientRect();
        const ratio = rect.height > 0 ? (e.clientY - rect.top) / rect.height : 0.5;
        if (ratio < 0.28) return "before";
        if (ratio > 0.72) return "after";
        return "into";
      };
      const handleOver = (e) => {
        if (!this.draggingGroupId || this.draggingGroupId === groupId) return;
        const pos = resolvePos(e);
        const plan = computeGroupReorder(this.groups, this.draggingGroupId, groupId, pos, MAX_GROUP_DEPTH);
        if (!plan) {
          if (this.activeGroupDrop?.el === hdr) this.setGroupDropIndicator(null, null);
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
        this.setGroupDropIndicator(hdr, pos, pos === "into" ? "\u8BBE\u4E3A\u5B50\u5206\u7EC4" : void 0);
      };
      hdr.addEventListener("dragenter", handleOver);
      hdr.addEventListener("dragover", handleOver);
      hdr.addEventListener("dragleave", (e) => {
        if (e.relatedTarget instanceof Node && hdr.contains(e.relatedTarget)) return;
        if (this.activeGroupDrop?.el === hdr) this.setGroupDropIndicator(null, null);
      });
      hdr.addEventListener("drop", (e) => {
        const movedId = this.draggingGroupId || e.dataTransfer?.getData(GROUP_DRAG_MIME) || null;
        if (!movedId || movedId === groupId) return;
        const pos = resolvePos(e);
        const plan = computeGroupReorder(this.groups, movedId, groupId, pos, MAX_GROUP_DEPTH);
        e.preventDefault();
        e.stopPropagation();
        this.clearDragState();
        if (!plan) return;
        void this.applyGroupReorder(movedId, plan.ids, plan.parentId, pos === "into");
      });
    }
    bindRootGroupDrop(el) {
      el.addEventListener("dragover", (e) => {
        if (!this.draggingGroupId) return;
        const plan = computeGroupReorder(this.groups, this.draggingGroupId, null, "after", MAX_GROUP_DEPTH);
        if (!plan) return;
        e.preventDefault();
        e.stopPropagation();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "move";
        this.setGroupDropIndicator(el, "after");
      });
      el.addEventListener("dragleave", (e) => {
        if (e.relatedTarget instanceof Node && el.contains(e.relatedTarget)) return;
        if (this.activeGroupDrop?.el === el) this.setGroupDropIndicator(null, null);
      });
      el.addEventListener("drop", (e) => {
        const movedId = this.draggingGroupId || e.dataTransfer?.getData(GROUP_DRAG_MIME) || null;
        if (!movedId) return;
        const plan = computeGroupReorder(this.groups, movedId, null, "after", MAX_GROUP_DEPTH);
        e.preventDefault();
        e.stopPropagation();
        this.clearDragState();
        if (!plan) return;
        void this.applyGroupReorder(movedId, plan.ids, null, false);
      });
    }
    async applyGroupReorder(movedId, ids, parentId, expandParent) {
      try {
        await webApi.reorderGroups({ ids, movedId, parentId });
        if (expandParent && parentId) {
          this.collapsed.delete(parentId);
          this.saveCollapsedState();
        }
        await this.refresh();
      } catch (err) {
        this.deps.toast(err instanceof Error ? err.message : "\u8C03\u6574\u5206\u7EC4\u987A\u5E8F\u5931\u8D25", "error");
      }
    }
    async moveHostsToGroup(hostIds, targetGroupId) {
      const toMove = hostsNeedingGroupMove(hostIds, this.hosts, targetGroupId, this.groups).filter((id) => !this.movingHostIds.has(id));
      if (toMove.length === 0) return;
      for (const id of toMove) this.movingHostIds.add(id);
      try {
        const firstAlias = this.hosts.find((h) => h.id === toMove[0])?.alias ?? "";
        await webApi.moveHostsGroup(toMove, targetGroupId);
        if (targetGroupId) {
          let changed = false;
          const { byId } = buildGroupTree(this.groups);
          let curr = targetGroupId;
          while (curr) {
            if (this.collapsed.delete(curr)) changed = true;
            curr = byId.get(curr)?.parentId ?? null;
          }
          if (changed) this.saveCollapsedState();
        }
        await this.refresh();
        const targetName = targetGroupId ? this.groups.find((g) => g.id === targetGroupId)?.name ?? "\u76EE\u6807\u5206\u7EC4" : "\u672A\u5206\u7EC4\u4E3B\u673A";
        if (toMove.length === 1) {
          this.deps.toast(`\u5DF2\u5C06\u300C${firstAlias}\u300D\u79FB\u81F3\u300C${targetName}\u300D`);
        } else {
          this.deps.toast(`\u5DF2\u5C06 ${toMove.length} \u53F0\u4E3B\u673A\u79FB\u81F3\u300C${targetName}\u300D`);
        }
      } catch (err) {
        this.deps.toast(err instanceof Error ? err.message : "\u79FB\u52A8\u5206\u7EC4\u5931\u8D25", "error");
      } finally {
        for (const id of toMove) this.movingHostIds.delete(id);
      }
    }
    async createGroupAndMoveHosts(hostIds) {
      const name = await this.deps.promptText("\u65B0\u5EFA\u5206\u7EC4\u5E76\u79FB\u5165\u6240\u9009\u4E3B\u673A");
      if (!name) return;
      try {
        const created = await webApi.saveGroup(name, void 0, null);
        await this.refresh();
        await this.moveHostsToGroup(hostIds, created.id);
      } catch (err) {
        this.deps.toast(err instanceof Error ? err.message : "\u521B\u5EFA\u5206\u7EC4\u5931\u8D25", "error");
      }
    }
    async createGroup(parentId = null) {
      const title = parentId ? "\u8F93\u5165\u65B0\u5B50\u5206\u7EC4\u540D\u79F0" : "\u8F93\u5165\u65B0\u5206\u7EC4\u540D\u79F0";
      const name = await this.deps.promptText(title);
      if (!name) return;
      try {
        await webApi.saveGroup(name, void 0, parentId);
        if (parentId) {
          this.collapsed.delete(parentId);
          this.saveCollapsedState();
        }
        await this.refresh();
      } catch (err) {
        this.deps.toast(err instanceof Error ? err.message : "\u6DFB\u52A0\u5206\u7EC4\u5931\u8D25", "error");
      }
    }
    async renameGroup(groupId, currentName) {
      const name = await this.deps.promptText("\u91CD\u547D\u540D\u5206\u7EC4", currentName);
      if (!name || name === currentName) return;
      try {
        await webApi.saveGroup(name, groupId);
        await this.refresh();
      } catch (err) {
        this.deps.toast(err instanceof Error ? err.message : "\u91CD\u547D\u540D\u5206\u7EC4\u5931\u8D25", "error");
      }
    }
    async deleteGroup(groupId, name, hostCount, childGroupCount) {
      const parts = [];
      if (childGroupCount > 0) parts.push(`\u5176\u4E0B ${childGroupCount} \u4E2A\u5B50\u5206\u7EC4\u5C06\u4E0A\u79FB\u4E00\u7EA7`);
      if (hostCount > 0) parts.push(`${hostCount} \u53F0\u76F4\u5C5E\u4E3B\u673A\u5C06\u79FB\u56DE\u300C\u672A\u5206\u7EC4\u4E3B\u673A\u300D\uFF0C\u51ED\u636E\u4E0D\u53D7\u5F71\u54CD`);
      const detail = parts.length > 0 ? `${parts.join("\uFF0C")}\u3002` : "\u5220\u9664\u540E\u8BE5\u7A7A\u5206\u7EC4\u5C06\u4ECE\u5DE6\u4FA7\u5217\u8868\u79FB\u9664\u3002";
      const ok = await this.deps.confirm(`\u5220\u9664\u5206\u7EC4\u300C${name}\u300D\uFF1F`, detail);
      if (!ok) return;
      try {
        await webApi.deleteGroup(groupId);
        this.collapsed.delete(groupId);
        this.saveCollapsedState();
        await this.refresh();
        this.deps.toast(`\u5DF2\u5220\u9664\u5206\u7EC4\u300C${name}\u300D`);
      } catch (err) {
        this.deps.toast(err instanceof Error ? err.message : "\u5220\u9664\u5206\u7EC4\u5931\u8D25", "error");
      }
    }
    async deleteHostsWithConfirm(ids) {
      const unique = Array.from(new Set(ids)).filter((id) => this.hosts.some((h) => h.id === id));
      if (unique.length === 0) return;
      if (unique.length === 1) {
        const host = this.hosts.find((h) => h.id === unique[0]);
        const ok2 = await this.deps.confirm(
          `\u5220\u9664\u4E3B\u673A\u300C${host.alias}\u300D\uFF1F`,
          "\u8FD9\u53F0\u4E3B\u673A\u7684\u914D\u7F6E\u4F1A\u4ECE\u672C\u673A\u79FB\u9664\uFF0C\u5DF2\u4FDD\u5B58\u7684\u5BC6\u7801\u6216\u79C1\u94A5\u4E5F\u4F1A\u4E00\u8D77\u5220\u6389\u3002"
        );
        if (!ok2) return;
        try {
          await webApi.deleteHost(host.id);
          await this.refresh();
        } catch (err) {
          this.deps.toast(err instanceof Error ? err.message : "\u5220\u9664\u4E3B\u673A\u5931\u8D25", "error");
        }
        return;
      }
      const aliases = unique.slice(0, 4).map((id) => this.hosts.find((h) => h.id === id)?.alias ?? id).join("\u3001");
      const suffix = unique.length > 4 ? ` \u7B49 ${unique.length} \u53F0` : "";
      const ok = await this.deps.confirm(
        `\u6279\u91CF\u5220\u9664\u9009\u4E2D\u7684 ${unique.length} \u53F0\u4E3B\u673A\uFF1F`,
        `\u5373\u5C06\u5220\u9664\uFF1A${aliases}${suffix}\u3002\u8FD9\u4E9B\u4E3B\u673A\u7684\u914D\u7F6E\u548C\u5DF2\u4FDD\u5B58\u51ED\u636E\u5C06\u4E00\u5E76\u79FB\u9664\uFF0C\u4E14\u65E0\u6CD5\u64A4\u9500\u3002`
      );
      if (!ok) return;
      try {
        const res = await webApi.deleteHosts(unique);
        await this.refresh();
        this.deps.toast(`\u5DF2\u5220\u9664 ${res.deleted} \u53F0\u4E3B\u673A`);
      } catch (err) {
        this.deps.toast(err instanceof Error ? err.message : "\u6279\u91CF\u5220\u9664\u4E3B\u673A\u5931\u8D25", "error");
      }
    }
    async connectHostsBatch(ids) {
      const unique = Array.from(new Set(ids)).filter((id) => this.hosts.some((h) => h.id === id));
      if (unique.length === 0) return;
      if (unique.length === 1) {
        this.deps.onOpenHost(unique[0]);
        return;
      }
      const activeIds = this.deps.getActiveHostIds?.() ?? /* @__PURE__ */ new Set();
      const toConnect = unique.filter((id) => !activeIds.has(id));
      if (toConnect.length === 0) {
        this.deps.toast("\u6240\u9009\u4E3B\u673A\u90FD\u5DF2\u5728\u7EBF\uFF0C\u65E0\u9700\u91CD\u590D\u8FDE\u63A5");
        return;
      }
      if (toConnect.length > BATCH_CONNECT_CONFIRM_THRESHOLD) {
        const ok = await this.deps.confirm(
          `\u540C\u65F6\u8FDE\u63A5 ${toConnect.length} \u53F0\u4E3B\u673A\uFF1F`,
          `\u5C06\u540C\u65F6\u6253\u5F00 ${toConnect.length} \u4E2A SSH \u4F1A\u8BDD\u6807\u7B7E${unique.length > toConnect.length ? `\uFF08\u5DF2\u8DF3\u8FC7 ${unique.length - toConnect.length} \u53F0\u5728\u7EBF\u4E3B\u673A\uFF09` : ""}\u3002`
        );
        if (!ok) return;
      }
      if (this.deps.onOpenHosts) {
        this.deps.onOpenHosts(toConnect);
      } else {
        for (const id of toConnect) this.deps.onOpenHost(id);
      }
      if (unique.length > toConnect.length) {
        this.deps.toast(`\u6B63\u5728\u8FDE\u63A5 ${toConnect.length} \u53F0\u4E3B\u673A\uFF08\u5DF2\u8DF3\u8FC7 ${unique.length - toConnect.length} \u53F0\u5728\u7EBF\uFF09`);
      } else {
        this.deps.toast(`\u6B63\u5728\u8FDE\u63A5 ${toConnect.length} \u53F0\u4E3B\u673A`);
      }
    }
    buildMoveToGroupSubmenu(hostIds) {
      const { flat } = buildGroupTree(this.groups);
      const effectiveGroups = new Set(
        hostIds.map((id) => this.hosts.find((h) => h.id === id)).filter((h) => Boolean(h)).map((h) => resolveEffectiveGroupId(h.groupId, this.groups))
      );
      const allIn = (gid) => effectiveGroups.size === 1 && effectiveGroups.has(gid);
      const entries = [
        {
          kind: "item",
          label: "\u672A\u5206\u7EC4\u4E3B\u673A",
          checked: allIn(null),
          disabled: allIn(null),
          onClick: () => void this.moveHostsToGroup(hostIds, null)
        }
      ];
      if (flat.length > 0) entries.push({ kind: "divider" });
      for (const item of flat) {
        const same = allIn(item.group.id);
        entries.push({
          kind: "item",
          label: item.label,
          checked: same,
          disabled: same,
          onClick: () => void this.moveHostsToGroup(hostIds, item.group.id)
        });
      }
      entries.push(
        { kind: "divider" },
        {
          kind: "item",
          label: "+ \u65B0\u5EFA\u5206\u7EC4\u5E76\u79FB\u5165\u2026",
          onClick: () => void this.createGroupAndMoveHosts(hostIds)
        }
      );
      return entries;
    }
    openHostContextMenu(x, y, hostIds) {
      const activeIds = this.deps.getActiveHostIds?.() ?? /* @__PURE__ */ new Set();
      if (hostIds.length === 1) {
        const host = this.hosts.find((h) => h.id === hostIds[0]);
        if (!host) return;
        const isOnline = activeIds.has(host.id);
        const entries2 = [
          { kind: "header", label: host.alias },
          { kind: "item", label: isOnline ? "\u5207\u6362\u4F1A\u8BDD" : "\u8FDE\u63A5\u4E3B\u673A", onClick: () => this.deps.onOpenHost(host.id) },
          ...isOnline ? [{ kind: "item", label: "\u518D\u5F00\u4F1A\u8BDD", onClick: () => this.deps.onOpenAnother(host.id) }] : [],
          { kind: "item", label: "\u7F16\u8F91\u4E3B\u673A", onClick: () => this.openModal(host) },
          { kind: "item", label: "\u79FB\u52A8\u5230\u5206\u7EC4", submenu: this.buildMoveToGroupSubmenu([host.id]) },
          { kind: "divider" },
          { kind: "item", label: "\u5220\u9664\u4E3B\u673A", danger: true, onClick: () => void this.deleteHostsWithConfirm([host.id]) }
        ];
        this.showContextMenu(x, y, entries2);
        return;
      }
      const entries = [
        { kind: "header", label: `\u5DF2\u9009 ${hostIds.length} \u53F0\u4E3B\u673A` },
        { kind: "item", label: `\u8FDE\u63A5\u6240\u9009\u4E3B\u673A (${hostIds.length} \u53F0)`, onClick: () => void this.connectHostsBatch(hostIds) },
        { kind: "item", label: "\u79FB\u52A8\u5230\u5206\u7EC4", submenu: this.buildMoveToGroupSubmenu(hostIds) },
        { kind: "divider" },
        { kind: "item", label: `\u6279\u91CF\u5220\u9664 (${hostIds.length} \u53F0)`, danger: true, onClick: () => void this.deleteHostsWithConfirm(hostIds) }
      ];
      this.showContextMenu(x, y, entries);
    }
    openGroupContextMenu(x, y, meta) {
      const canNest = meta.id !== null && meta.depth + 1 < MAX_GROUP_DEPTH;
      const entries = [
        { kind: "header", label: meta.title },
        {
          kind: "item",
          label: meta.id ? "\u5728\u6B64\u5206\u7EC4\u65B0\u5EFA\u4E3B\u673A" : "\u65B0\u5EFA\u4E3B\u673A",
          onClick: () => this.openModal(null, meta.id)
        },
        ...meta.id ? [{
          kind: "item",
          label: canNest ? "\u65B0\u5EFA\u5B50\u5206\u7EC4" : `\u65B0\u5EFA\u5B50\u5206\u7EC4 (\u5DF2\u8FBE ${MAX_GROUP_DEPTH} \u5C42\u4E0A\u9650)`,
          disabled: !canNest,
          onClick: () => void this.createGroup(meta.id)
        }] : [],
        ...meta.subtreeHostIds.length > 0 ? [{
          kind: "item",
          label: `\u8FDE\u63A5\u7EC4\u5185\u4E3B\u673A (${meta.subtreeHostIds.length} \u53F0)`,
          onClick: () => void this.connectHostsBatch(meta.subtreeHostIds)
        }] : [],
        { kind: "divider" },
        { kind: "item", label: "\u5168\u90E8\u5C55\u5F00", onClick: () => this.expandAllGroups() },
        { kind: "item", label: "\u5168\u90E8\u6536\u8D77", onClick: () => this.collapseAllGroups() }
      ];
      if (meta.id) {
        const groupId = meta.id;
        const title = meta.title;
        entries.push(
          { kind: "divider" },
          { kind: "item", label: "\u91CD\u547D\u540D\u5206\u7EC4", onClick: () => void this.renameGroup(groupId, title) },
          {
            kind: "item",
            label: "\u5220\u9664\u5206\u7EC4",
            danger: true,
            onClick: () => void this.deleteGroup(groupId, title, meta.directHostCount, meta.childGroupCount)
          }
        );
      }
      this.showContextMenu(x, y, entries);
    }
    openBlankContextMenu(x, y) {
      const entries = [
        { kind: "item", label: "\u65B0\u5EFA\u4E3B\u673A", onClick: () => this.openModal(null, null) },
        { kind: "item", label: "\u65B0\u5EFA\u5206\u7EC4", onClick: () => void this.createGroup(null) },
        { kind: "divider" },
        { kind: "item", label: "\u5168\u90E8\u5C55\u5F00", onClick: () => this.expandAllGroups() },
        { kind: "item", label: "\u5168\u90E8\u6536\u8D77", onClick: () => this.collapseAllGroups() }
      ];
      this.showContextMenu(x, y, entries);
    }
    showContextMenu(x, y, entries) {
      const menu = document.getElementById("host-tree-context-menu");
      if (!menu) return;
      this.closeContextMenus();
      this.renderMenuEntries(menu, entries, false);
      this.positionFloatingMenu(menu, x, y);
      menu.classList.remove("hidden");
      this.clampFloatingMenu(menu, x, y);
    }
    showSubmenu(anchorEl, entries) {
      const submenu = document.getElementById("host-tree-submenu");
      if (!submenu) return;
      this.submenuTriggerEl?.classList.remove("open");
      this.submenuTriggerEl = anchorEl;
      anchorEl.classList.add("open");
      this.renderMenuEntries(submenu, entries, true);
      submenu.classList.remove("hidden");
      const aRect = anchorEl.getBoundingClientRect();
      const sRect = submenu.getBoundingClientRect();
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      let left = aRect.right + 2;
      if (left + sRect.width > vw - 8) left = Math.max(8, aRect.left - sRect.width - 2);
      let top = aRect.top - 4;
      if (top + sRect.height > vh - 8) top = Math.max(8, vh - sRect.height - 8);
      submenu.style.left = `${left}px`;
      submenu.style.top = `${top}px`;
    }
    hideSubmenu() {
      document.getElementById("host-tree-submenu")?.classList.add("hidden");
      this.submenuTriggerEl?.classList.remove("open");
      this.submenuTriggerEl = null;
    }
    closeContextMenus() {
      document.getElementById("host-tree-context-menu")?.classList.add("hidden");
      this.hideSubmenu();
    }
    renderMenuEntries(container, entries, isSubmenu) {
      container.textContent = "";
      for (const entry of entries) {
        if (entry.kind === "divider") {
          const div = document.createElement("div");
          div.className = "menu-divider";
          container.appendChild(div);
          continue;
        }
        if (entry.kind === "header") {
          const hdr = document.createElement("div");
          hdr.className = "menu-header";
          hdr.textContent = entry.label ?? "";
          container.appendChild(hdr);
          continue;
        }
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "menu-item";
        btn.setAttribute("role", "menuitem");
        if (entry.danger) btn.classList.add("danger");
        if (entry.disabled) {
          btn.classList.add("disabled");
          btn.disabled = true;
        }
        if (entry.checked !== void 0) {
          const check = document.createElement("span");
          check.className = "menu-check";
          check.textContent = entry.checked ? "\u2713" : "";
          btn.appendChild(check);
        }
        const label = document.createElement("span");
        label.className = "menu-label";
        label.textContent = entry.label ?? "";
        btn.appendChild(label);
        if (entry.submenu) {
          btn.classList.add("has-submenu");
          const arrow = document.createElement("span");
          arrow.className = "menu-arrow";
          arrow.textContent = "\u25B8";
          btn.appendChild(arrow);
          const subEntries = entry.submenu;
          btn.addEventListener("mouseenter", () => this.showSubmenu(btn, subEntries));
          btn.addEventListener("click", (e) => {
            e.stopPropagation();
            this.showSubmenu(btn, subEntries);
          });
        } else {
          if (!isSubmenu) {
            btn.addEventListener("mouseenter", () => this.hideSubmenu());
          }
          btn.addEventListener("click", (e) => {
            e.stopPropagation();
            this.closeContextMenus();
            entry.onClick?.();
          });
        }
        container.appendChild(btn);
      }
    }
    positionFloatingMenu(el, x, y) {
      el.style.left = `${x}px`;
      el.style.top = `${y}px`;
    }
    clampFloatingMenu(el, x, y) {
      const rect = el.getBoundingClientRect();
      const left = Math.max(8, Math.min(x, window.innerWidth - rect.width - 8));
      const top = Math.max(8, Math.min(y, window.innerHeight - rect.height - 8));
      el.style.left = `${left}px`;
      el.style.top = `${top}px`;
    }
    setBoxSelectMode(enabled) {
      this.boxSelectMode = enabled;
      const btn = document.getElementById("host-box-select-toggle");
      if (btn) {
        btn.classList.toggle("active", enabled);
        btn.setAttribute("aria-pressed", enabled ? "true" : "false");
        btn.title = enabled ? "\u6846\u9009\u6A21\u5F0F\u5DF2\u5F00\u542F\uFF1A\u5728\u4EFB\u610F\u672A\u9009\u4E2D\u4E3B\u673A\u6216\u7A7A\u767D\u5904\u62D6\u51FA\u9009\u6846\uFF0C\u62D6\u52A8\u5DF2\u9009\u4E2D\u4E3B\u673A\u53EF\u79FB\u52A8\u5206\u7EC4\uFF08Esc \u9000\u51FA\uFF09" : "\u5F00\u542F\u6846\u9009\u6A21\u5F0F\uFF08\u4E5F\u53EF\u6309\u4F4F Alt \u968F\u65F6\u5728\u4EFB\u610F\u4F4D\u7F6E\u6846\u9009\uFF09";
      }
      document.getElementById("host-tree")?.classList.toggle("box-select-mode", enabled);
    }
    bindMarqueeSelection() {
      const tree = document.getElementById("host-tree");
      const marquee = document.getElementById("host-marquee");
      if (!tree || !marquee) return;
      tree.addEventListener("click", (e) => {
        if (!this.suppressNextClick) return;
        this.suppressNextClick = false;
        e.preventDefault();
        e.stopPropagation();
      }, true);
      tree.addEventListener("mousedown", (e) => {
        if (e.button !== 0) return;
        const target = e.target;
        if (target?.closest(".host-actions, .group-ops, .group-drop-ungroup, input, a")) return;
        const forceMarquee = e.altKey;
        if (!forceMarquee && target?.closest("button")) return;
        const hitItem = target?.closest(".host-item") ?? null;
        const hitHeader = target?.closest(".group-hdr") ?? null;
        if (!forceMarquee) {
          if (this.boxSelectMode) {
            if (hitItem?.dataset.hostId && this.selectedHostIds.has(hitItem.dataset.hostId)) return;
            if (hitHeader) return;
          } else if (hitItem || hitHeader) {
            return;
          }
        }
        const initialRect = tree.getBoundingClientRect();
        if (e.clientX >= initialRect.left + tree.clientWidth || e.clientY >= initialRect.top + tree.clientHeight) return;
        e.preventDefault();
        tree.focus({ preventScroll: true });
        this.cleanupMarquee?.();
        const startClientX = e.clientX;
        const startClientY = e.clientY;
        const startContentX = e.clientX - initialRect.left + tree.scrollLeft;
        const startContentY = e.clientY - initialRect.top + tree.scrollTop;
        const additive = e.ctrlKey || e.metaKey || e.shiftKey;
        const baseSelected = additive ? Array.from(this.selectedHostIds) : [];
        let moved = false;
        const onMove = (ev) => {
          if (!moved && Math.hypot(ev.clientX - startClientX, ev.clientY - startClientY) < MARQUEE_THRESHOLD_PX) {
            return;
          }
          if (!moved) {
            moved = true;
            this.isBoxSelecting = true;
            tree.classList.add("is-box-selecting");
            marquee.classList.remove("hidden");
          }
          const rect = tree.getBoundingClientRect();
          const edge = 24;
          if (ev.clientY < rect.top + edge) tree.scrollTop -= Math.ceil((rect.top + edge - ev.clientY) / 2);
          else if (ev.clientY > rect.bottom - edge) tree.scrollTop += Math.ceil((ev.clientY - (rect.bottom - edge)) / 2);
          const curX = ev.clientX - rect.left + tree.scrollLeft;
          const curY = ev.clientY - rect.top + tree.scrollTop;
          const contentBox = {
            left: Math.min(startContentX, curX),
            top: Math.min(startContentY, curY),
            right: Math.max(startContentX, curX),
            bottom: Math.max(startContentY, curY)
          };
          const visLeft = Math.max(rect.left, contentBox.left - tree.scrollLeft + rect.left);
          const visTop = Math.max(rect.top, contentBox.top - tree.scrollTop + rect.top);
          const visRight = Math.min(rect.right, contentBox.right - tree.scrollLeft + rect.left);
          const visBottom = Math.min(rect.bottom, contentBox.bottom - tree.scrollTop + rect.top);
          marquee.style.left = `${visLeft}px`;
          marquee.style.top = `${visTop}px`;
          marquee.style.width = `${Math.max(0, visRight - visLeft)}px`;
          marquee.style.height = `${Math.max(0, visBottom - visTop)}px`;
          const hitIds = [];
          tree.querySelectorAll(".host-item").forEach((itemEl) => {
            const itemId = itemEl.dataset.hostId;
            if (!itemId) return;
            const r = itemEl.getBoundingClientRect();
            const itemBox = {
              left: r.left - rect.left + tree.scrollLeft,
              top: r.top - rect.top + tree.scrollTop,
              right: r.right - rect.left + tree.scrollLeft,
              bottom: r.bottom - rect.top + tree.scrollTop
            };
            if (rectsIntersect(contentBox, itemBox)) hitIds.push(itemId);
          });
          const nextAnchor = hitIds.length > 0 ? hitIds[hitIds.length - 1] : this.selectionAnchorId;
          this.applySelection(resolveBoxSelection(baseSelected, hitIds, additive), nextAnchor);
        };
        const finish = () => {
          window.removeEventListener("mousemove", onMove);
          window.removeEventListener("mouseup", finish);
          window.removeEventListener("blur", finish);
          this.cleanupMarquee = null;
          marquee.classList.add("hidden");
          tree.classList.remove("is-box-selecting");
          this.isBoxSelecting = false;
          if (moved) {
            this.suppressNextClick = true;
            window.setTimeout(() => {
              this.suppressNextClick = false;
            }, 0);
          } else if (!additive && !hitItem && !hitHeader) {
            this.applySelection([], null);
          }
        };
        this.cleanupMarquee = finish;
        window.addEventListener("mousemove", onMove);
        window.addEventListener("mouseup", finish);
        window.addEventListener("blur", finish);
      });
    }
    bindEvents() {
      this.bindMarqueeSelection();
      const tree = document.getElementById("host-tree");
      tree?.addEventListener("contextmenu", (e) => {
        if (e.target?.closest(".host-item, .group-hdr")) return;
        e.preventDefault();
        this.openBlankContextMenu(e.clientX, e.clientY);
      });
      tree?.addEventListener("scroll", () => this.closeContextMenus());
      document.addEventListener("mousedown", (e) => {
        const target = e.target;
        if (target?.closest("#host-tree-context-menu, #host-tree-submenu")) return;
        this.closeContextMenus();
      });
      window.addEventListener("resize", () => this.closeContextMenus());
      window.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          const menu = document.getElementById("host-tree-context-menu");
          if (menu && !menu.classList.contains("hidden")) {
            this.closeContextMenus();
          }
        }
      });
      document.getElementById("host-box-select-toggle")?.addEventListener("click", () => {
        this.setBoxSelectMode(!this.boxSelectMode);
        tree?.focus({ preventScroll: true });
      });
      document.getElementById("host-selection-connect")?.addEventListener("click", () => {
        void this.connectHostsBatch(Array.from(this.selectedHostIds));
      });
      document.getElementById("host-selection-delete")?.addEventListener("click", () => {
        void this.deleteHostsWithConfirm(Array.from(this.selectedHostIds));
      });
      document.getElementById("host-selection-clear")?.addEventListener("click", () => {
        this.applySelection([], null);
      });
      tree?.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          if (this.selectedHostIds.size > 0) {
            e.preventDefault();
            this.applySelection([], null);
          } else if (this.boxSelectMode) {
            e.preventDefault();
            this.setBoxSelectMode(false);
          }
        } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "a" && this.visibleHostIds.length > 0) {
          e.preventDefault();
          this.applySelection(this.visibleHostIds, this.visibleHostIds[this.visibleHostIds.length - 1]);
        }
      });
      document.getElementById("filter")?.addEventListener("input", () => this.render());
      document.getElementById("add-host")?.addEventListener("click", () => this.openModal(null));
      sudoInput("clear-sudo").addEventListener("change", () => {
        sudoInput("sudo-password").disabled = sudoInput("clear-sudo").checked;
      });
      document.getElementById("host-dialog")?.addEventListener("close", () => {
        sudoInput("sudo-password").value = "";
      });
      document.getElementById("cancel-host")?.addEventListener("click", () => document.getElementById("host-dialog").close());
      document.getElementById("add-group")?.addEventListener("click", () => void this.createGroup(null));
      document.querySelectorAll('input[name="auth"]').forEach((r) => r.addEventListener("change", () => {
        const isKey = document.querySelector('input[name="auth"]:checked').value === "privateKey";
        document.getElementById("password-field")?.classList.toggle("hidden", isKey);
        document.getElementById("key-field")?.classList.toggle("hidden", !isKey);
      }));
      const pickFile = document.getElementById("pick-key-file");
      pickFile?.addEventListener("change", async () => {
        if (pickFile.files?.[0]) document.getElementById("field-key").value = await pickFile.files[0].text();
      });
      document.getElementById("host-form")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const auth = document.querySelector('input[name="auth"]:checked').value;
        try {
          await webApi.saveHost({
            id: this.editingHost?.id,
            alias: document.getElementById("field-alias").value,
            host: document.getElementById("field-host").value,
            port: Number(document.getElementById("field-port").value),
            username: document.getElementById("field-user").value,
            authType: auth,
            sudoUsername: sudoInput("sudo-user").value.trim(),
            sudoPassword: sudoInput("clear-sudo").checked ? "" : sudoInput("sudo-password").value,
            clearSudoPassword: sudoInput("clear-sudo").checked,
            autoSudo: sudoInput("auto-sudo").checked,
            allowCredentialRead: sudoInput("read-credentials").checked,
            secret: auth === "password" ? document.getElementById("field-password").value : document.getElementById("field-key").value,
            passphrase: document.getElementById("field-passphrase").value,
            groupId: document.getElementById("field-group").value || null,
            jumpHostId: document.getElementById("field-jump").value || null,
            tags: document.getElementById("field-tags").value.split(",").map((t) => t.trim()).filter(Boolean),
            notes: document.getElementById("field-notes").value,
            clearFingerprint: document.getElementById("field-clear-fp").checked
          });
          document.getElementById("host-dialog").close();
          await this.refresh();
        } catch (err) {
          document.getElementById("form-error").textContent = err instanceof Error ? err.message : "\u4FDD\u5B58\u5931\u8D25";
        }
      });
    }
  };
  function sudoInput(name) {
    return document.getElementById("field-" + name);
  }
  function resolveHostAiBadge(tags) {
    if (!tags?.length) return null;
    if (tags.some((t) => t.toLowerCase() === "ai:deny")) {
      return { label: "AI \u7981\u7528", cls: "deny", title: "\u4E3B\u673A\u5E26\u6709 ai:deny \u6807\u7B7E\uFF0C\u5DF2\u7981\u6B62\u6240\u6709 AI MCP \u5DE5\u5177\u8BBF\u95EE" };
    }
    if (tags.some((t) => t.toLowerCase() === "ai:readonly")) {
      return { label: "AI \u53EA\u8BFB", cls: "readonly", title: "\u4E3B\u673A\u5E26\u6709 ai:readonly \u6807\u7B7E\uFF0C\u4EC5\u5141\u8BB8 AI \u6267\u884C\u53EA\u8BFB\u67E5\u8BE2" };
    }
    return null;
  }

  // src/renderer/sftp-logic.ts
  var PARALLEL_UPLOAD_THRESHOLD_BYTES = 64 * 1024 * 1024;
  var DEFAULT_PARALLEL_UPLOAD_CONCURRENCY = 4;
  function editorSaveBlock(truncated) {
    return truncated ? "\u8FD9\u4E2A\u6587\u4EF6\u53EA\u6253\u5F00\u4E86\u524D\u9762\u4E00\u6BB5\uFF0C\u5199\u56DE\u4F1A\u622A\u6389\u540E\u9762\u7684\u5185\u5BB9" : null;
  }
  function keepEditorOpen(dirty, discardConfirmed) {
    return dirty && !discardConfirmed;
  }
  function failedLoadEffect(haveListing) {
    return haveListing ? "keep" : "show-error";
  }
  function remoteChildPath(dir, name) {
    const trimmed = name.trim();
    if (!trimmed || trimmed === "." || trimmed === "..") return null;
    if (/[/\\\0]/.test(trimmed)) return null;
    const base = !dir || dir === "/" ? "" : dir.replace(/\/+$/, "");
    return `${base}/${trimmed}`;
  }
  function remoteSubPath(dir, relativePath) {
    if (!relativePath || relativePath.includes("\0")) return null;
    const normalized = relativePath.replace(/\\/g, "/").replace(/^\/+/, "");
    if (!normalized) return null;
    const parts = normalized.split("/");
    for (const part of parts) {
      const trimmed = part.trim();
      if (!trimmed || trimmed === "." || trimmed === "..") return null;
    }
    const base = !dir || dir === "/" ? "" : dir.replace(/\/+$/, "");
    return `${base}/${parts.join("/")}`;
  }
  function planUploads(dir, existingNames, files) {
    const existing = new Set(existingNames);
    const seenPaths = /* @__PURE__ */ new Set();
    const overwriteSeen = /* @__PURE__ */ new Set();
    const send = [];
    const skipped = [];
    const overwrite = [];
    for (const [sourceIndex, file] of files.entries()) {
      const relRaw = (file.relativePath ?? "").trim();
      const isSubPath = relRaw.includes("/") || relRaw.includes("\\");
      const label = relRaw || file.name.trim() || "\u672A\u547D\u540D";
      const path = isSubPath ? remoteSubPath(dir, relRaw) : remoteChildPath(dir, file.name);
      if (!path) {
        skipped.push({ name: label, reason: `${label} \u7684\u8DEF\u5F84\u5305\u542B\u975E\u6CD5\u5B57\u7B26\u6216 ..` });
        continue;
      }
      if (seenPaths.has(path)) {
        skipped.push({ name: label, reason: `${label} \u5728\u8FD9\u4E00\u6279\u91CC\u91CD\u540D\uFF0C\u5DF2\u8DF3\u8FC7` });
        continue;
      }
      seenPaths.add(path);
      const topName = isSubPath ? relRaw.replace(/\\/g, "/").replace(/^\/+/, "").split("/")[0] : file.name;
      if (existing.has(topName) && !overwriteSeen.has(topName)) {
        overwriteSeen.add(topName);
        overwrite.push(topName);
      }
      send.push({
        sourceIndex,
        name: file.name,
        relativePath: isSubPath ? relRaw.replace(/\\/g, "/").replace(/^\/+/, "") : file.name,
        path,
        ensureParent: isSubPath
      });
    }
    return { send, skipped, overwrite };
  }
  function computeChunkPlan(totalBytes, chunkSize, completedOffsets = []) {
    if (totalBytes <= 0 || chunkSize <= 0) return [];
    const done = new Set(completedOffsets);
    const plan = [];
    for (let offset = 0; offset < totalBytes; offset += chunkSize) {
      if (done.has(offset)) continue;
      plan.push({ offset, size: Math.min(chunkSize, totalBytes - offset) });
    }
    return plan;
  }
  function formatSpeed(bps) {
    if (!Number.isFinite(bps) || bps <= 0) return "";
    if (bps < 1024) return `${Math.round(bps)} B/s`;
    const units = ["KB/s", "MB/s", "GB/s"];
    let val = bps / 1024;
    let u = 0;
    while (val >= 1024 && u < units.length - 1) {
      val /= 1024;
      u += 1;
    }
    return `${val >= 100 ? val.toFixed(0) : val.toFixed(1)} ${units[u]}`;
  }
  function formatEta(remainingBytes, bps) {
    if (!Number.isFinite(remainingBytes) || !Number.isFinite(bps) || remainingBytes <= 0 || bps <= 0) return "";
    const sec = Math.ceil(remainingBytes / bps);
    if (sec < 60) return `\u5269\u4F59 ${sec}s`;
    const min = Math.floor(sec / 60);
    const remSec = sec % 60;
    if (min < 60) return remSec > 0 ? `\u5269\u4F59 ${min}m${remSec}s` : `\u5269\u4F59 ${min}m`;
    const hr = Math.floor(min / 60);
    const remMin = min % 60;
    return remMin > 0 ? `\u5269\u4F59 ${hr}h${remMin}m` : `\u5269\u4F59 ${hr}h`;
  }
  function normPosixDir(dir) {
    if (!dir || dir === "/") return "/";
    const cleaned = dir.replace(/\/+$/, "");
    return cleaned || "/";
  }
  function shouldRefreshOnUploadDone(task, boundSession, currentDir) {
    if (!boundSession || task.direction !== "upload" || task.status !== "done") return false;
    if (task.sessionId !== boundSession) return false;
    const cur = normPosixDir(currentDir);
    const remote = task.remotePath || "";
    if (!remote.startsWith("/")) return false;
    if (cur === "/") return true;
    return remote === cur || remote.startsWith(`${cur}/`);
  }
  function filterTransferTasks(tasks, filter) {
    if (filter === "all") return [...tasks];
    return tasks.filter((t) => t.direction === filter);
  }
  function summarizeTransfers(tasks) {
    let running = 0;
    let downloads = 0;
    let uploads = 0;
    let totalSpeedBps = 0;
    for (const t of tasks) {
      if (t.direction === "download") downloads += 1;
      else uploads += 1;
      if (t.status === "running") {
        running += 1;
        totalSpeedBps += t.speedBps || 0;
      }
    }
    return { total: tasks.length, running, downloads, uploads, totalSpeedBps };
  }
  function shortenPathMiddle(raw, maxLen = 40) {
    const text = raw.trim();
    if (text.length <= maxLen) return text;
    const keepHead = Math.max(8, Math.floor((maxLen - 3) * 0.42));
    const keepTail = Math.max(10, maxLen - 3 - keepHead);
    return `${text.slice(0, keepHead)}...${text.slice(-keepTail)}`;
  }
  function deletePrompt(kind, name) {
    if (kind === "symlink") {
      return {
        title: `\u5220\u9664\u94FE\u63A5\u300C${name}\u300D\uFF1F`,
        body: "\u53EA\u4F1A\u53BB\u6389\u8FD9\u4E2A\u7B26\u53F7\u94FE\u63A5\uFF0C\u4E0D\u4F1A\u5220\u9664\u5B83\u6307\u5411\u7684\u6587\u4EF6\u6216\u76EE\u5F55\u3002"
      };
    }
    if (kind === "dir") {
      return {
        title: `\u5220\u9664\u76EE\u5F55\u300C${name}\u300D\uFF1F`,
        body: "\u8FD9\u4E2A\u76EE\u5F55\u4F1A\u9012\u5F52\u5220\u9664\uFF0C\u91CC\u9762\u7684\u6587\u4EF6\u548C\u5B50\u76EE\u5F55\u90FD\u4F1A\u53BB\u6389\uFF0C\u800C\u4E14\u4E0D\u80FD\u6062\u590D\u3002"
      };
    }
    return {
      title: `\u5220\u9664\u300C${name}\u300D\uFF1F`,
      body: "\u8FD9\u4E2A\u6587\u4EF6\u4F1A\u4ECE\u8FDC\u7AEF\u5220\u9664\uFF0C\u4E0D\u80FD\u6062\u590D\u3002"
    };
  }
  function chmodPrompt(kind) {
    if (kind === "symlink") {
      return "\u8FD9\u4F1A\u4FEE\u6539\u94FE\u63A5\u6307\u5411\u7684\u6587\u4EF6\uFF0C\u4E0D\u662F\u94FE\u63A5\u672C\u8EAB\u3002\u8F93\u5165\u5B83\u7684\u516B\u8FDB\u5236\u6743\u9650";
    }
    return "\u8F93\u5165\u516B\u8FDB\u5236\u6743\u9650 (\u4F8B\u5982 755 \u6216 644)";
  }
  function parseOctalMode(raw) {
    const text = raw.trim();
    if (!/^[0-7]{3,4}$/.test(text)) return null;
    return Number.parseInt(text, 8);
  }

  // src/renderer/sftp-split-logic.ts
  function resolveSftpHostState(session) {
    if (!session) {
      return {
        canSftp: false,
        status: "no_session",
        badgeText: "\u672A\u9009\u4E2D\u4E3B\u673A",
        emptyMessage: "\u6CA1\u6709\u6253\u5F00\u7684\u4E3B\u673A\u4F1A\u8BDD\u3002\u53CC\u51FB\u5DE6\u4FA7\u4E3B\u673A\u8FDE\u63A5\u540E\uFF0C\u8FD9\u91CC\u5C06\u540C\u6B65\u5448\u73B0\u8FDC\u7A0B\u6587\u4EF6\u3002"
      };
    }
    if (session.kind === "local") {
      return {
        canSftp: false,
        status: "local_unsupported",
        badgeText: "\u672C\u673A\u7EC8\u7AEF (\u4E0D\u652F\u6301 SFTP)",
        emptyMessage: "\u5F53\u524D\u4E3A\u672C\u673A\u7EC8\u7AEF\u3002SFTP \u6587\u4EF6\u7BA1\u7406\u4EC5\u652F\u6301\u8FDC\u7A0B SSH \u4E3B\u673A\uFF0C\u8BF7\u5728\u4E0A\u65B9\u5207\u6362\u81F3 SSH \u4E3B\u673A\u6807\u7B7E\u3002"
      };
    }
    if (session.closed) {
      const name = session.alias || (session.host ? `${session.username ?? ""}@${session.host}` : "\u8FDC\u7A0B\u4E3B\u673A");
      return {
        canSftp: false,
        status: "closed",
        badgeText: `${name} (\u5DF2\u65AD\u5F00)`,
        emptyMessage: `\u4E3B\u673A\u300C${name}\u300D\u8FDE\u63A5\u5DF2\u65AD\u5F00\u3002\u8BF7\u5728\u4E0A\u65B9\u6807\u7B7E\u70B9\u51FB\u91CD\u65B0\u8FDE\u63A5\u540E\u518D\u64CD\u4F5C\u6587\u4EF6\u3002`
      };
    }
    const hostDetail = session.host ? ` (${session.username ? `${session.username}@` : ""}${session.host})` : "";
    const label = `${session.alias || "\u8FDC\u7A0B\u4E3B\u673A"}${hostDetail}`;
    return {
      canSftp: true,
      status: "active",
      badgeText: label,
      emptyMessage: ""
    };
  }
  function resolveSplitVisibility(state) {
    const { sftpSideSplit, currentView: currentView2 } = state;
    if (currentView2 === "monitor") {
      return {
        isSplitActive: sftpSideSplit,
        showTerminal: false,
        showSftp: false,
        showMonitor: true,
        menuActionText: sftpSideSplit ? "\u5173\u95ED\u53F3\u4FA7\u6587\u4EF6\u5206\u5C4F" : "\u5728\u53F3\u4FA7\u5206\u5C4F\u6253\u5F00\u6587\u4EF6"
      };
    }
    if (currentView2 === "sftp") {
      return {
        isSplitActive: sftpSideSplit,
        showTerminal: false,
        showSftp: true,
        showMonitor: false,
        menuActionText: sftpSideSplit ? "\u5173\u95ED\u53F3\u4FA7\u6587\u4EF6\u5206\u5C4F" : "\u5728\u53F3\u4FA7\u5206\u5C4F\u6253\u5F00\u6587\u4EF6"
      };
    }
    if (sftpSideSplit) {
      return {
        isSplitActive: true,
        showTerminal: true,
        showSftp: true,
        showMonitor: false,
        menuActionText: "\u5173\u95ED\u53F3\u4FA7\u6587\u4EF6\u5206\u5C4F"
      };
    }
    return {
      isSplitActive: false,
      showTerminal: true,
      showSftp: false,
      showMonitor: false,
      menuActionText: "\u5728\u53F3\u4FA7\u5206\u5C4F\u6253\u5F00\u6587\u4EF6"
    };
  }

  // src/renderer/sftp-panel.ts
  function formatBytes(bytes) {
    if (bytes < 1024) return `${bytes} B`;
    const units = ["KB", "MB", "GB", "TB"];
    let v = bytes / 1024;
    let u = 0;
    while (v >= 1024 && u < units.length - 1) {
      v /= 1024;
      u += 1;
    }
    return `${v.toFixed(1)} ${units[u]}`;
  }
  function getFileMeta(name, kind) {
    if (kind === "symlink") return { icon: "\u{1F517}", cls: "file-link" };
    if (kind === "dir") return { icon: "\u{1F4C1}", cls: "file-dir" };
    const dot = name.lastIndexOf(".");
    const ext = dot > 0 ? name.slice(dot + 1).toLowerCase() : "";
    switch (ext) {
      case "sh":
      case "bash":
      case "zsh":
      case "bat":
      case "cmd":
      case "ps1":
        return { icon: "\u26A1", cls: "file-sh" };
      case "conf":
      case "config":
      case "yaml":
      case "yml":
      case "json":
      case "toml":
      case "ini":
      case "env":
      case "xml":
        return { icon: "\u2699\uFE0F", cls: "file-conf" };
      case "tar":
      case "gz":
      case "zip":
      case "tgz":
      case "7z":
      case "rar":
      case "xz":
      case "bz2":
        return { icon: "\u{1F4E6}", cls: "file-archive" };
      case "log":
      case "out":
      case "err":
        return { icon: "\u{1F4DD}", cls: "file-log" };
      case "key":
      case "pem":
      case "pub":
      case "crt":
      case "cer":
      case "p12":
        return { icon: "\u{1F511}", cls: "file-key" };
      case "py":
      case "rs":
      case "js":
      case "ts":
      case "go":
      case "java":
      case "c":
      case "cpp":
      case "h":
      case "html":
      case "css":
        return { icon: "\u{1F4BB}", cls: "file-code" };
      default:
        return { icon: "\u{1F4C4}", cls: "file-default" };
    }
  }
  var SftpController = class _SftpController {
    currentDir = "/";
    boundSession = null;
    sessionDirMap = /* @__PURE__ */ new Map();
    showHidden = false;
    lastSig = "";
    loadTicket = 0;
    editorTicket = 0;
    transfers = /* @__PURE__ */ new Map();
    editingPath = null;
    editingSession = null;
    editorSaving = false;
    editorTruncated = false;
    editorClosePending = false;
    listedNames = [];
    haveListing = false;
    dirCache = /* @__PURE__ */ new Map();
    static CACHE_TTL_MS = 3e4;
    static MAX_CACHE_ENTRIES = 100;
    filterInput = document.getElementById("sftp-filter");
    fileContextMenu = document.getElementById("sftp-file-context-menu");
    blankContextMenu = document.getElementById("sftp-blank-context-menu");
    activeContextEntry = null;
    filterQuery = "";
    filterTimer;
    currentEntries = [];
    sortField = "name";
    sortOrder = "asc";
    pathInput = document.getElementById("sftp-path");
    breadcrumbsEl = document.getElementById("sftp-breadcrumbs");
    editPathBtn = document.getElementById("sftp-edit-path");
    goBtn = document.getElementById("sftp-go");
    archiveCurrentBtn = document.getElementById("sftp-archive-current");
    archiveFastBtn = document.getElementById("sftp-archive-fast");
    batchBar = document.getElementById("sftp-batch-bar");
    batchCountEl = document.getElementById("sftp-batch-count");
    selectAllEl = document.getElementById("sftp-select-all");
    dragOverlay = document.getElementById("sftp-drag-overlay");
    dragTarget = document.getElementById("sftp-drag-target");
    bodyEl = document.getElementById("sftp-body");
    tableEl = document.getElementById("sftp-table");
    emptyEl = document.getElementById("sftp-empty");
    wrapEl = document.getElementById("sftp-table-wrap");
    txListEl = document.getElementById("transfer-list");
    txSumEl = document.getElementById("transfer-summary");
    navTransferWrap = document.getElementById("nav-transfer-wrap");
    navTransferBtn = document.getElementById("nav-transfer-toggle");
    navTransferBadge = document.getElementById("nav-transfer-badge");
    transferPopover = document.getElementById("nav-transfer-panel");
    transferPopoverList = document.getElementById("transfer-popover-list");
    transferPopoverSpeed = document.getElementById("transfer-popover-speed");
    transferDirPathEl = document.getElementById("transfer-dir-path");
    selectedPaths = /* @__PURE__ */ new Set();
    activeUploads = /* @__PURE__ */ new Map();
    retryableUploads = /* @__PURE__ */ new Map();
    retryableDownloads = /* @__PURE__ */ new Map();
    batchCancelGen = 0;
    refreshTimer = null;
    transferPanelOpen = false;
    transferFilter = "all";
    effectiveDownloadDir = "";
    editorDlg = document.getElementById("editor-dialog");
    editorContent = document.getElementById("editor-content");
    editorPathEl = document.getElementById("editor-path");
    editorGutter = document.getElementById("editor-gutter");
    editorDirtyBadge = document.getElementById("editor-dirty-badge");
    editorFileIcon = document.getElementById("editor-file-icon");
    editorCursorPos = document.getElementById("editor-cursor-pos");
    editorLineCount = document.getElementById("editor-line-count");
    editorCharCount = document.getElementById("editor-char-count");
    editorMaximizeBtn = document.getElementById("editor-maximize-btn");
    editorReloadBtn = document.getElementById("editor-reload-btn");
    closeEditorBtn = document.getElementById("close-editor-btn");
    editorOriginalContent = "";
    isEditorDirty = false;
    deps;
    constructor(deps) {
      this.deps = deps;
      this.bindEvents();
    }
    setShowHidden(flag) {
      this.showHidden = flag;
      if (this.deps.getActiveSshId()) void this.load(this.currentDir);
    }
    setDownloadDir(effectivePath) {
      this.effectiveDownloadDir = effectivePath || "";
      if (this.transferDirPathEl) {
        this.transferDirPathEl.textContent = this.effectiveDownloadDir ? shortenPathMiddle(this.effectiveDownloadDir, 34) : "\u7CFB\u7EDF\u9ED8\u8BA4\u4E0B\u8F7D\u76EE\u5F55";
        this.transferDirPathEl.title = this.effectiveDownloadDir || "\u7CFB\u7EDF\u9ED8\u8BA4\u4E0B\u8F7D\u76EE\u5F55";
      }
    }
    setTransferPanelOpen(open) {
      this.transferPanelOpen = open;
      this.transferPopover?.classList.toggle("hidden", !open);
      this.navTransferBtn?.setAttribute("aria-expanded", String(open));
      if (open) {
        this.deps.onTransferPanelOpen?.();
        this.renderTransfers();
      }
    }
    currentPath() {
      return this.currentDir;
    }
    invalidateCache(dirPath) {
      const sid = this.deps.getActiveSshId();
      if (!sid) return;
      if (dirPath) {
        this.dirCache.delete(this.getCacheKey(sid, dirPath));
      } else {
        for (const key of this.dirCache.keys()) {
          if (key.startsWith(`${sid}:`)) this.dirCache.delete(key);
        }
      }
    }
    getCacheKey(sid, dirPath) {
      const norm = dirPath === "/" ? "/" : dirPath.replace(/\/+$/, "");
      return `${sid}:${norm}`;
    }
    syncSession() {
      const sid = this.deps.getActiveSshId();
      const sessionInfo = this.deps.getActiveSessionInfo ? this.deps.getActiveSessionInfo() : null;
      const hostState = resolveSftpHostState(sessionInfo);
      const hostBadge = document.getElementById("sftp-host-badge");
      if (hostBadge) {
        hostBadge.textContent = hostState.badgeText;
        hostBadge.className = `badge-host-link ${hostState.status === "active" ? "active" : hostState.status === "closed" ? "closed" : ""}`;
      }
      const switched = sid !== this.boundSession;
      if (switched) {
        this.loadTicket++;
        this.editorTicket++;
        this.currentEntries = [];
        this.tableEl.classList.remove("loading");
      }
      this.boundSession = sid;
      const active = Boolean(sid);
      for (const id of [
        "sftp-up",
        "sftp-path",
        "sftp-edit-path",
        "sftp-go",
        "sftp-mkdir",
        "sftp-upload",
        "sftp-upload-folder",
        "sftp-archive-current",
        "sftp-archive-fast",
        "sftp-refresh",
        "sftp-sync-term",
        "sftp-filter"
      ]) {
        const el = document.getElementById(id);
        if (el) el.disabled = !active;
      }
      this.selectedPaths.clear();
      this.updateBatchBar();
      if (switched || !sid) window.clearTimeout(this.filterTimer);
      if (!sid) {
        this.currentDir = "/";
        this.listedNames = [];
        this.currentEntries = [];
        if (this.filterInput) this.filterInput.value = "";
        this.filterQuery = "";
        this.haveListing = false;
        this.showListingMessage(hostState.emptyMessage || "\u7A7A\u95F2\u3002\u8FDE\u4E0A SSH \u4F1A\u8BDD\u540E\uFF0C\u8FD9\u91CC\u663E\u793A\u8BE5\u4F1A\u8BDD\u7684\u5F53\u524D\u76EE\u5F55\u3002", true);
        if (this.breadcrumbsEl) this.breadcrumbsEl.textContent = "";
        this.deps.onDirChange?.("/");
        return;
      }
      if (switched) {
        const remembered = this.sessionDirMap.get(sid) || "~";
        this.currentDir = remembered === "~" ? "/" : remembered;
        this.listedNames = [];
        this.haveListing = false;
        const targetLabel = remembered === "~" ? "\u5BB6\u76EE\u5F55 (~)" : `\u76EE\u5F55 ${remembered}`;
        this.showListingMessage(`\u6B63\u5728\u8BFB\u53D6 ${hostState.badgeText} \u7684${targetLabel} \u2026`, true);
        this.deps.onDirChange?.(this.currentDir);
        void this.load(remembered);
        return;
      }
      void this.load(this.currentDir);
    }
    showListingMessage(message, clearSig) {
      if (clearSig) this.lastSig = "";
      this.bodyEl.textContent = "";
      this.tableEl.classList.add("hidden");
      this.emptyEl.classList.remove("hidden");
      this.emptyEl.textContent = message;
    }
    renderBreadcrumbs(dirPath) {
      if (!this.breadcrumbsEl) return;
      this.breadcrumbsEl.textContent = "";
      const norm = dirPath === "/" ? "/" : dirPath.replace(/\/+$/, "");
      const parts = norm.split("/").filter(Boolean);
      const rootChip = document.createElement("span");
      rootChip.className = `breadcrumb-chip ${parts.length === 0 ? "active" : ""}`;
      rootChip.textContent = "\u{1F3E0} /";
      rootChip.title = "\u6839\u76EE\u5F55 (/)";
      rootChip.addEventListener("click", (e) => {
        e.stopPropagation();
        void this.load("/");
      });
      this.breadcrumbsEl.appendChild(rootChip);
      let accum = "";
      for (let i = 0; i < parts.length; i++) {
        const seg = parts[i];
        accum += `/${seg}`;
        const targetPath = accum;
        const isLast = i === parts.length - 1;
        const sep = document.createElement("span");
        sep.className = "breadcrumb-sep";
        sep.textContent = "\u203A";
        this.breadcrumbsEl.appendChild(sep);
        const chip = document.createElement("span");
        chip.className = `breadcrumb-chip ${isLast ? "active" : ""}`;
        chip.textContent = seg;
        chip.title = targetPath;
        chip.addEventListener("click", (e) => {
          e.stopPropagation();
          void this.load(targetPath);
        });
        this.breadcrumbsEl.appendChild(chip);
      }
    }
    showPathInput(show) {
      if (!this.breadcrumbsEl || !this.pathInput) return;
      if (show) {
        this.breadcrumbsEl.classList.add("hidden");
        this.editPathBtn?.classList.add("hidden");
        this.pathInput.classList.remove("hidden");
        this.goBtn?.classList.remove("hidden");
        this.pathInput.focus();
        this.pathInput.select();
      } else {
        this.breadcrumbsEl.classList.remove("hidden");
        this.editPathBtn?.classList.remove("hidden");
        this.pathInput.classList.add("hidden");
        this.goBtn?.classList.add("hidden");
      }
    }
    /**
     * `notify`：跳转失败时提示，并留下已经列出的目录。
     * `defer`：这次失败不提示、不换列表，把结果交回调用方。
     * 符号链接需要后者。`load` 自己接住列表错误后会正常返回，调用方的 catch 接不到。
     */
    async load(dirPath, failure = "notify", force = false) {
      const sid = this.deps.getActiveSshId();
      if (!sid) return "idle";
      const requested = dirPath || "/";
      const cacheKey = this.getCacheKey(sid, requested);
      const now = Date.now();
      const ticket = ++this.loadTicket;
      const cached = !force ? this.dirCache.get(cacheKey) : void 0;
      if (cached && now - cached.timestamp < _SftpController.CACHE_TTL_MS) {
        this.tableEl.classList.remove("loading");
        this.currentDir = requested;
        this.sessionDirMap.set(sid, this.currentDir);
        this.pathInput.value = this.currentDir;
        this.renderBreadcrumbs(this.currentDir);
        this.haveListing = true;
        this.showPathInput(false);
        this.deps.onDirChange?.(this.currentDir);
        this.listedNames = cached.list.map((entry) => entry.name);
        const visible = cached.list.filter((e) => this.showHidden || !e.name.startsWith("."));
        this.currentEntries = visible;
        const sig = `${sid}|${this.currentDir}|${visible.map((e) => `${e.path}:${e.size}:${e.mtimeMs}:${e.mode}`).join("|")}`;
        if (sig !== this.lastSig) {
          this.lastSig = sig;
          this.applyFilter();
        }
        return "shown";
      }
      this.tableEl.classList.add("loading");
      try {
        const needsResolve = requested === "~" || requested.startsWith("~/");
        let resolvedDir = requested;
        let list;
        if (needsResolve) {
          const res = await webApi.sftpListResolved(sid, requested);
          resolvedDir = res.dir || "/";
          list = res.entries;
        } else {
          list = await webApi.sftpList(sid, requested);
        }
        if (!this.listingCurrent(sid, ticket)) return "idle";
        if (this.dirCache.size >= _SftpController.MAX_CACHE_ENTRIES) {
          const oldest = this.dirCache.keys().next().value;
          if (oldest) this.dirCache.delete(oldest);
        }
        this.dirCache.set(this.getCacheKey(sid, resolvedDir), { list, timestamp: Date.now() });
        this.currentDir = resolvedDir;
        this.sessionDirMap.set(sid, this.currentDir);
        this.pathInput.value = this.currentDir;
        this.renderBreadcrumbs(this.currentDir);
        this.haveListing = true;
        this.showPathInput(false);
        this.deps.onDirChange?.(this.currentDir);
        this.listedNames = list.map((entry) => entry.name);
        const visible = list.filter((e) => this.showHidden || !e.name.startsWith("."));
        this.currentEntries = visible;
        const sig = `${sid}|${this.currentDir}|${visible.map((e) => `${e.path}:${e.size}:${e.mtimeMs}:${e.mode}`).join("|")}`;
        if (sig === this.lastSig) return "shown";
        this.lastSig = sig;
        this.applyFilter();
        return "shown";
      } catch (err) {
        if (!this.listingCurrent(sid, ticket)) return "idle";
        if (failure === "defer") return "failed";
        const message = err instanceof Error ? err.message : "SFTP \u8BFB\u53D6\u5931\u8D25";
        if (failedLoadEffect(this.haveListing) === "keep") {
          this.deps.toast(message, "error");
          if (!this.pathInput.classList.contains("hidden")) this.pathInput.focus();
          return "failed";
        }
        this.listedNames = [];
        this.showListingMessage(message, true);
        return "failed";
      } finally {
        if (this.listingCurrent(sid, ticket)) this.tableEl.classList.remove("loading");
      }
    }
    /** 后发出的请求，以及仍是这个会话的请求，才允许改列表。 */
    listingCurrent(sessionId, ticket) {
      return this.deps.getActiveSshId() === sessionId && ticket === this.loadTicket;
    }
    onTransferProgress(task) {
      if (task.direction === "upload") {
        for (const [id, existing] of Array.from(this.transfers.entries())) {
          if (id !== task.id && id.startsWith("upload-err-") && existing.sessionId === task.sessionId && existing.remotePath === task.remotePath) {
            this.transfers.delete(id);
            const retry = this.retryableUploads.get(id);
            if (retry) {
              this.retryableUploads.delete(id);
              this.retryableUploads.set(task.id, retry);
            }
          }
        }
      }
      this.transfers.set(task.id, task);
      if (this.transfers.size > 100) {
        const oldest = this.transfers.keys().next().value;
        if (oldest) this.transfers.delete(oldest);
      }
      if (task.status === "done") {
        this.retryableUploads.delete(task.id);
        this.retryableDownloads.delete(task.id);
      }
      this.renderTransfers();
      if (shouldRefreshOnUploadDone(task, this.boundSession, this.currentDir)) {
        this.scheduleCurrentDirRefresh();
      }
    }
    scheduleCurrentDirRefresh() {
      if (this.refreshTimer !== null) window.clearTimeout(this.refreshTimer);
      this.refreshTimer = window.setTimeout(() => {
        this.refreshTimer = null;
        if (!this.deps.getActiveSshId()) return;
        this.invalidateCache(this.currentDir);
        void this.load(this.currentDir, "notify", true);
      }, 300);
    }
    sortEntries(entries) {
      const isAsc = this.sortOrder === "asc";
      return [...entries].sort((a, b) => {
        const aIsDir = a.kind === "dir";
        const bIsDir = b.kind === "dir";
        if (aIsDir && !bIsDir) return -1;
        if (!aIsDir && bIsDir) return 1;
        let cmp = 0;
        if (this.sortField === "name") {
          cmp = a.name.localeCompare(b.name, void 0, { sensitivity: "base", numeric: true });
        } else if (this.sortField === "size") {
          cmp = a.size - b.size;
        } else if (this.sortField === "mtime") {
          cmp = (a.mtimeMs || 0) - (b.mtimeMs || 0);
        }
        return isAsc ? cmp : -cmp;
      });
    }
    updateSortIndicators() {
      for (const field of ["name", "size", "mtime"]) {
        const th = document.getElementById(`th-sort-${field}`);
        const indicator = th?.querySelector(".sort-indicator");
        if (indicator) {
          if (this.sortField === field) {
            indicator.textContent = this.sortOrder === "asc" ? " \u25B2" : " \u25BC";
          } else {
            indicator.textContent = "";
          }
        }
      }
    }
    setSort(field) {
      if (this.sortField === field) {
        this.sortOrder = this.sortOrder === "asc" ? "desc" : "asc";
      } else {
        this.sortField = field;
        this.sortOrder = field === "mtime" || field === "size" ? "desc" : "asc";
      }
      this.applyFilter();
    }
    visibleEntries() {
      if (!this.filterQuery) return this.currentEntries;
      const q = this.filterQuery.toLowerCase();
      return this.currentEntries.filter((e) => e.name.toLowerCase().includes(q));
    }
    applyFilter() {
      const sorted = this.sortEntries(this.visibleEntries());
      this.updateSortIndicators();
      this.renderEntries(sorted);
    }
    updateBatchBar() {
      const count = this.selectedPaths.size;
      if (this.batchBar) this.batchBar.classList.toggle("hidden", count === 0);
      if (this.batchCountEl) this.batchCountEl.textContent = `\u5DF2\u9009 ${count} \u9879`;
      if (this.selectAllEl) {
        const total = this.visibleEntries().length;
        this.selectAllEl.checked = total > 0 && count === total;
        this.selectAllEl.indeterminate = count > 0 && count < total;
      }
    }
    renderEntries(entries) {
      this.bodyEl.textContent = "";
      const visibleSet = new Set(entries.map((e) => e.path));
      for (const p of Array.from(this.selectedPaths)) {
        if (!visibleSet.has(p)) this.selectedPaths.delete(p);
      }
      this.updateBatchBar();
      if (!entries.length) {
        this.tableEl.classList.add("hidden");
        this.emptyEl.classList.remove("hidden");
        this.emptyEl.textContent = this.filterQuery ? "\u672A\u627E\u5230\u5339\u914D\u7684\u6587\u4EF6\u6216\u76EE\u5F55\u3002" : "\u8FD9\u4E2A\u76EE\u5F55\u662F\u7A7A\u7684\u3002";
        return;
      }
      this.tableEl.classList.remove("hidden");
      this.emptyEl.classList.add("hidden");
      for (const entry of entries) {
        const tr = document.createElement("tr");
        const checkTd = document.createElement("td");
        checkTd.className = "col-check";
        const cb = document.createElement("input");
        cb.type = "checkbox";
        cb.checked = this.selectedPaths.has(entry.path);
        cb.addEventListener("click", (e) => e.stopPropagation());
        cb.addEventListener("change", () => {
          if (cb.checked) this.selectedPaths.add(entry.path);
          else this.selectedPaths.delete(entry.path);
          this.updateBatchBar();
        });
        checkTd.appendChild(cb);
        tr.appendChild(checkTd);
        const nameTd = document.createElement("td");
        const nameBtn = document.createElement("span");
        const isDir = entry.kind === "dir";
        const meta = getFileMeta(entry.name, entry.kind);
        nameBtn.textContent = `${meta.icon} ${entry.name}`;
        nameBtn.style.cursor = "pointer";
        nameBtn.className = `sftp-item-name ${meta.cls}`;
        nameTd.appendChild(nameBtn);
        tr.appendChild(nameTd);
        const cols = [
          { val: entry.permissions, cls: "mono col-perm" },
          { val: isDir ? "--" : formatBytes(entry.size), cls: "mono" },
          { val: entry.mtimeMs ? new Date(entry.mtimeMs).toLocaleString() : "--", cls: "mono col-mtime" }
        ];
        for (const col of cols) {
          const td = document.createElement("td");
          td.className = col.cls;
          td.textContent = col.val;
          tr.appendChild(td);
        }
        const opsTd = document.createElement("td");
        opsTd.className = "sftp-ops-cell";
        if (!isDir) {
          this.addOpBtn(opsTd, "\u7F16\u8F91", "\u5728\u7EBF\u7F16\u8F91", () => void this.openEditor(entry.path));
          this.addOpBtn(opsTd, "\u4E0B\u8F7D", "\u4E0B\u8F7D\u5230\u672C\u5730", () => this.triggerDownload(entry.path));
        } else {
          this.addOpBtn(opsTd, "\u6253\u5305", "\u6253\u5305\u4E0B\u8F7D (.tar.gz)", () => this.triggerArchiveDownload(entry.path));
        }
        this.addOpBtn(opsTd, "\u6539\u540D", "\u91CD\u547D\u540D", () => void this.renameItem(entry));
        this.addOpBtn(opsTd, "\u6743\u9650", "\u4FEE\u6539\u6743\u9650\u4F4D (chmod)", () => void this.chmodItem(entry));
        this.addOpBtn(opsTd, "\u5220\u9664", "\u5220\u9664\u6587\u4EF6\u6216\u76EE\u5F55", () => void this.deleteItem(entry), true);
        tr.appendChild(opsTd);
        const handleOpen = () => {
          if (isDir) {
            void this.load(entry.path);
          } else if (entry.kind === "file") {
            void this.openEditor(entry.path);
          } else {
            void this.openSymlink(entry.path);
          }
        };
        nameBtn.addEventListener("click", (e) => {
          e.stopPropagation();
          handleOpen();
        });
        tr.addEventListener("dblclick", (e) => {
          e.stopPropagation();
          handleOpen();
        });
        tr.addEventListener("contextmenu", (e) => {
          e.preventDefault();
          e.stopPropagation();
          this.openFileContextMenu(e.clientX, e.clientY, entry);
        });
        this.bodyEl.appendChild(tr);
      }
    }
    addOpBtn(parent, label, title, onClick, isDanger = false) {
      const b = document.createElement("button");
      b.type = "button";
      b.className = `btn-op${isDanger ? " btn-op-danger" : ""}`;
      b.title = title;
      b.textContent = label;
      b.addEventListener("click", (e) => {
        e.stopPropagation();
        onClick();
      });
      parent.appendChild(b);
    }
    openFileContextMenu(x, y, entry) {
      this.closeContextMenus();
      if (!this.fileContextMenu || !this.deps.getActiveSshId()) return;
      this.activeContextEntry = entry;
      const isDir = entry.kind === "dir";
      const openLabel = document.getElementById("ctx-open-label");
      const openIcon = document.getElementById("ctx-open-icon");
      const downloadLabel = document.getElementById("ctx-download-label");
      if (openLabel) openLabel.textContent = isDir ? "\u6253\u5F00\u76EE\u5F55" : "\u5728\u7EBF\u7F16\u8F91";
      if (openIcon) openIcon.textContent = isDir ? "\u{1F4C2}" : "\u{1F4C4}";
      if (downloadLabel) downloadLabel.textContent = isDir ? "\u6253\u5305\u4E0B\u8F7D (.tar.gz)" : "\u4E0B\u8F7D\u6587\u4EF6";
      this.positionMenu(this.fileContextMenu, x, y);
      this.fileContextMenu.classList.remove("hidden");
    }
    openBlankContextMenu(x, y) {
      this.closeContextMenus();
      if (!this.blankContextMenu || !this.deps.getActiveSshId()) return;
      this.positionMenu(this.blankContextMenu, x, y);
      this.blankContextMenu.classList.remove("hidden");
    }
    closeContextMenus() {
      this.fileContextMenu?.classList.add("hidden");
      this.blankContextMenu?.classList.add("hidden");
      this.activeContextEntry = null;
    }
    positionMenu(menu, x, y) {
      const pad = 10;
      const maxX = window.innerWidth - 180;
      const maxY = window.innerHeight - 260;
      menu.style.left = `${Math.min(x, maxX - pad)}px`;
      menu.style.top = `${Math.min(y, maxY - pad)}px`;
    }
    /** 先列目录。列开了就是指向目录的链接。列不开再按文件打开，当前列表留着。 */
    async openSymlink(path) {
      const outcome = await this.load(path, "defer");
      if (outcome === "failed") await this.openEditor(path);
    }
    async openEditor(remotePath) {
      const sid = this.deps.getActiveSshId();
      if (!sid) {
        this.deps.toast("\u6CA1\u6709\u4ECD\u8FDE\u63A5\u7684 SSH \u4F1A\u8BDD\uFF0C\u8BFB\u4E0D\u4E86\u8FD9\u4E2A\u6587\u4EF6", "error");
        return;
      }
      const ticket = ++this.editorTicket;
      try {
        const res = await webApi.sftpReadText(sid, remotePath);
        if (ticket !== this.editorTicket || this.deps.getActiveSshId() !== sid) return;
        this.editingPath = remotePath;
        this.editingSession = sid;
        this.editorTruncated = res.truncated;
        this.setSaveEnabled(!res.truncated);
        const fileName = remotePath.split("/").pop() || "\u6587\u4EF6";
        const meta = getFileMeta(fileName, "file");
        if (this.editorFileIcon) this.editorFileIcon.textContent = meta.icon;
        this.editorPathEl.textContent = res.truncated ? `${remotePath}\uFF08\u4EC5\u9884\u89C8\u524D 256KB\uFF09` : remotePath;
        this.editorPathEl.title = remotePath;
        this.editorContent.value = res.content;
        this.editorOriginalContent = res.content;
        this.checkEditorDirty();
        this.updateEditorGutter();
        this.updateEditorCursorInfo();
        this.editorDlg.showModal();
        requestAnimationFrame(() => this.editorContent.focus());
      } catch (err) {
        if (ticket === this.editorTicket) this.deps.toast(err instanceof Error ? err.message : "\u8BFB\u53D6\u6587\u4EF6\u5931\u8D25", "error");
      }
    }
    updateEditorGutter() {
      if (!this.editorGutter) return;
      const lines = this.editorContent.value.split("\n");
      const count = lines.length;
      let nums = "";
      for (let i = 1; i <= count; i++) {
        nums += (i === 1 ? "" : "\n") + i;
      }
      this.editorGutter.textContent = nums;
      if (this.editorLineCount) this.editorLineCount.textContent = `\u5171 ${count} \u884C`;
      if (this.editorCharCount) this.editorCharCount.textContent = `${this.editorContent.value.length} \u5B57\u7B26`;
    }
    updateEditorCursorInfo() {
      if (!this.editorCursorPos) return;
      const pos = this.editorContent.selectionStart ?? 0;
      const textBefore = this.editorContent.value.substring(0, pos);
      const lines = textBefore.split("\n");
      const lineNum = lines.length;
      const colNum = lines[lines.length - 1].length + 1;
      this.editorCursorPos.textContent = `\u884C ${lineNum}, \u5217 ${colNum}`;
    }
    checkEditorDirty() {
      if (!this.editorDirtyBadge) return;
      const dirty = this.editorContent.value !== this.editorOriginalContent;
      this.isEditorDirty = dirty;
      this.editorDirtyBadge.className = `editor-dirty-badge ${dirty ? "dirty" : "clean"}`;
      this.editorDirtyBadge.textContent = dirty ? "\u25CF \u672A\u4FDD\u5B58" : "\u2713 \u5DF2\u4FDD\u5B58";
    }
    setSaveEnabled(enabled) {
      const saveBtn = document.getElementById("save-editor-btn");
      if (!saveBtn) return;
      saveBtn.disabled = !enabled;
      saveBtn.textContent = enabled ? "\u4FDD\u5B58\u5199\u56DE (Ctrl+S)" : "\u4E0D\u80FD\u5199\u56DE";
    }
    async saveEditorContent() {
      const blocked = editorSaveBlock(this.editorTruncated);
      if (blocked) {
        this.deps.toast(blocked, "error");
        return false;
      }
      const decision = editorWriteGuard(this.editingSession, this.deps.getActiveSshId(), this.editorSaving);
      if (decision === "idle" || decision === "busy" || !this.editingPath || !this.editingSession) return false;
      if (decision === "disconnected") {
        this.deps.toast("\u8FD9\u4E2A\u4F1A\u8BDD\u5DF2\u7ECF\u65AD\u5F00\uFF0C\u4FEE\u6539\u8FD8\u7559\u5728\u7F16\u8F91\u5668\u91CC", "error");
        return false;
      }
      const sid = this.editingSession;
      const path = this.editingPath;
      this.editorSaving = true;
      try {
        const submitted = this.editorContent.value;
        const ticket = this.editorTicket;
        await webApi.sftpWriteText(sid, path, submitted);
        if (ticket !== this.editorTicket || sid !== this.editingSession || path !== this.editingPath) return false;
        this.editorOriginalContent = submitted;
        this.checkEditorDirty();
        this.deps.toast(`\u5DF2\u5199\u56DE\u8FDC\u7AEF\u6587\u4EF6: ${path.split("/").pop()}`);
        this.invalidateCache(this.currentDir);
        void this.load(this.currentDir, "notify", true);
        return !this.isEditorDirty;
      } catch (err) {
        this.deps.toast(err instanceof Error ? `\u4FDD\u5B58\u5931\u8D25: ${err.message}` : "\u4FDD\u5B58\u5931\u8D25", "error");
        return false;
      } finally {
        this.editorSaving = false;
      }
    }
    finishEditor() {
      this.editingPath = null;
      this.editingSession = null;
      this.editorTruncated = false;
      this.isEditorDirty = false;
      this.setSaveEnabled(true);
      this.editorDlg.close();
    }
    async handleCloseEditor() {
      if (this.editorClosePending || this.editorSaving) return;
      if (this.isEditorDirty) {
        this.editorClosePending = true;
        let discard = false;
        try {
          discard = await this.deps.confirm("\u653E\u5F03\u672A\u4FDD\u5B58\u7684\u4FEE\u6539\uFF1F", "\u5173\u95ED\u540E\uFF0C\u8FD9\u6B21\u7F16\u8F91\u4E0D\u4F1A\u5199\u56DE\u8FDC\u7AEF\u3002", "\u653E\u5F03\u4FEE\u6539");
        } finally {
          this.editorClosePending = false;
        }
        if (keepEditorOpen(true, discard)) return;
      }
      this.finishEditor();
    }
    async triggerDownload(remotePath) {
      const name = remotePath.split("/").pop() || "file";
      await this.startGrantedDownload(remotePath, "file", name);
    }
    async triggerArchiveDownload(remotePath, compress = true) {
      const name = remotePath === "/" ? "root" : remotePath.split("/").filter(Boolean).pop() || "archive";
      const ext = compress ? "tar.gz" : "tar";
      const started = await this.startGrantedDownload(remotePath, "archive", `${name}.${ext}`, { compress });
      if (started) this.deps.toast(compress ? `\u5F00\u59CB\u6D41\u5F0F\u6253\u5305\u4E0B\u8F7D ${name}.${ext}` : `\u5F00\u59CB\u514D\u538B\u7F29\u9AD8\u901F\u76F4\u51FA ${name}.${ext}`);
    }
    async downloadSelectedItems(compress) {
      const items = this.currentEntries.filter((e) => this.selectedPaths.has(e.path)).map((e) => e.name);
      if (!items.length) return;
      const base = this.currentDir === "/" ? "root" : this.currentDir.split("/").filter(Boolean).pop() || "selection";
      const ext = compress ? "tar.gz" : "tar";
      const filename = `${base}-${items.length}items.${ext}`;
      const started = await this.startGrantedDownload(this.currentDir, "archive", filename, { compress, items });
      if (started) this.deps.toast(`\u5F00\u59CB\u6279\u91CF\u4E0B\u8F7D ${items.length} \u9879 (${filename})`);
    }
    async deleteSelectedItems() {
      const sid = this.deps.getActiveSshId();
      const targets = this.currentEntries.filter((e) => this.selectedPaths.has(e.path));
      if (!sid || !targets.length) return;
      const preview = targets.slice(0, 6).map((e) => e.name).join("\u3001");
      const more = targets.length > 6 ? ` \u7B49 ${targets.length} \u9879` : "";
      const ok = await this.deps.confirm(
        `\u5220\u9664\u5DF2\u9009\u7684 ${targets.length} \u4E2A\u6587\u4EF6/\u76EE\u5F55\uFF1F`,
        `\u5C06\u6C38\u4E45\u5220\u9664\uFF08\u76EE\u5F55\u9012\u5F52\u5220\u9664\uFF0C\u8F6F\u94FE\u4EC5\u5220\u94FE\u63A5\uFF09\uFF1A${preview}${more}`,
        "\u786E\u8BA4\u5220\u9664"
      );
      if (!ok) return;
      let deleted = 0;
      let failed = 0;
      let firstErr = "";
      for (const entry of targets) {
        try {
          await webApi.sftpDelete(sid, entry.path);
          deleted += 1;
        } catch (err) {
          failed += 1;
          if (!firstErr) firstErr = err instanceof Error ? err.message : "\u5220\u9664\u5931\u8D25";
        }
      }
      this.selectedPaths.clear();
      this.updateBatchBar();
      this.invalidateCache(this.currentDir);
      await this.load(this.currentDir, "notify", true);
      if (failed === 0) this.deps.toast(`\u5DF2\u5220\u9664 ${deleted} \u9879`);
      else this.deps.toast(`${firstErr}\uFF08\u5DF2\u5220 ${deleted} \u9879\uFF0C\u5931\u8D25 ${failed} \u9879\uFF09`, "error");
    }
    async startGrantedDownload(remotePath, kind, _filename, opts) {
      const sid = this.deps.getActiveSshId();
      if (!sid) return false;
      try {
        const started = await webApi.sftpDownloadToDisk(sid, remotePath, kind, opts);
        this.retryableDownloads.set(started.tid, { sid, remotePath, kind, opts });
        if (started.downloadDir) this.setDownloadDir(started.downloadDir);
        this.setTransferPanelOpen(true);
        return true;
      } catch (err) {
        this.deps.toast(err instanceof Error ? err.message : "\u4E0B\u8F7D\u6CA1\u6709\u5F00\u59CB", "error");
        return false;
      }
    }
    async renameItem(entry) {
      const sid = this.deps.getActiveSshId();
      if (!sid) return;
      const nextName = await this.deps.promptText(`\u91CD\u547D\u540D ${entry.name}`, entry.name);
      if (!nextName || nextName === entry.name) return;
      if (nextName.includes("/") || nextName.includes("\\")) {
        this.deps.toast("\u540D\u5B57\u91CC\u4E0D\u80FD\u5E26\u659C\u6760", "error");
        return;
      }
      const slash = entry.path.lastIndexOf("/");
      const parent = slash <= 0 ? "" : entry.path.slice(0, slash);
      try {
        await webApi.sftpRename(sid, entry.path, `${parent}/${nextName}`);
        this.invalidateCache(parent || "/");
        await this.load(parent || "/", "notify", true);
      } catch (err) {
        this.deps.toast(err instanceof Error ? err.message : "\u91CD\u547D\u540D\u5931\u8D25", "error");
      }
    }
    async chmodItem(entry) {
      const sid = this.deps.getActiveSshId();
      if (!sid) return;
      let initialMode = entry.mode;
      if (entry.kind === "symlink") {
        try {
          const res = await webApi.sftpStat(sid, entry.path);
          initialMode = res.mode;
        } catch (err) {
          const reason = err instanceof Error ? err.message : String(err);
          this.deps.toast("\u65E0\u6CD5\u8BFB\u53D6\u94FE\u63A5\u76EE\u6807\u6743\u9650\uFF0C\u8BF7\u68C0\u67E5\u76EE\u6807\u6216\u91CD\u65B0\u8FDE\u63A5\u540E\u518D\u8BD5\u3002" + reason, "error");
          return;
        }
      }
      if (sid !== this.deps.getActiveSshId()) return;
      const raw = await this.deps.promptText(chmodPrompt(entry.kind), initialMode.toString(8));
      if (sid !== this.deps.getActiveSshId()) return;
      if (!raw) return;
      const mode = parseOctalMode(raw);
      if (mode === null) return this.deps.toast("\u6743\u9650\u683C\u5F0F\u65E0\u6548\uFF0C\u8BF7\u7528\u4E09\u4F4D\u6216\u56DB\u4F4D\u516B\u8FDB\u5236", "error");
      try {
        await webApi.sftpChmod(sid, entry.path, mode);
        this.invalidateCache(this.currentDir);
        await this.load(this.currentDir, "notify", true);
      } catch (err) {
        this.deps.toast(err instanceof Error ? err.message : "\u4FEE\u6539\u6743\u9650\u5931\u8D25", "error");
      }
    }
    async deleteItem(entry) {
      const sid = this.deps.getActiveSshId();
      if (!sid) return;
      const prompt = deletePrompt(entry.kind, entry.name);
      const ok = await this.deps.confirm(prompt.title, prompt.body);
      if (!ok) return;
      try {
        await webApi.sftpDelete(sid, entry.path);
        this.invalidateCache(this.currentDir);
        await this.load(this.currentDir, "notify", true);
      } catch (err) {
        this.deps.toast(err instanceof Error ? err.message : "\u5220\u9664\u5931\u8D25", "error");
      }
    }
    async uploadFiles(files) {
      if (!files?.length) return;
      const prepared = Array.from(files).map((file) => ({
        file,
        relativePath: file.webkitRelativePath || void 0
      }));
      await this.uploadPreparedFiles(prepared);
    }
    async uploadPreparedFiles(entries) {
      const sid = this.deps.getActiveSshId();
      if (!sid || !entries.length) return;
      const dir = this.currentDir;
      const plan = planUploads(
        dir,
        this.listedNames,
        entries.map(({ file, relativePath }) => ({ name: file.name, size: file.size, relativePath }))
      );
      for (const item of plan.skipped) this.deps.toast(item.reason, "error");
      let send = plan.send;
      if (plan.overwrite.length) {
        const preview = plan.overwrite.slice(0, 6).join("\u3001");
        const more = plan.overwrite.length > 6 ? ` \u7B49 ${plan.overwrite.length} \u4E2A` : "";
        const ok = await this.deps.confirm(
          `\u8986\u76D6 ${plan.overwrite.length} \u4E2A\u540C\u540D\u6587\u4EF6/\u76EE\u5F55\uFF1F`,
          `\u4EE5\u4E0B\u76EE\u6807\u5DF2\u5B58\u5728\u5C06\u88AB\u66FF\u6362\u6216\u5408\u5E76\u5199\u5165\uFF1A${preview}${more}`,
          "\u8986\u76D6"
        );
        if (!ok) {
          const skip = new Set(plan.overwrite);
          send = send.filter((item) => !skip.has(item.relativePath.split("/")[0]));
          if (!send.length) {
            this.deps.toast("\u6CA1\u6709\u4E0A\u4F20\uFF0C\u540C\u540D\u6587\u4EF6\u4FDD\u6301\u539F\u6837");
            return;
          }
        }
      }
      if (!send.length) return;
      this.setTransferPanelOpen(true);
      const batchGen = this.batchCancelGen;
      let failed = 0;
      let cancelled = 0;
      let firstError = "";
      let uploaded = 0;
      let cursor = 0;
      const workerCount = Math.min(3, send.length);
      const workers = Array.from({ length: workerCount }, async () => {
        while (cursor < send.length) {
          if (this.batchCancelGen !== batchGen) break;
          const item = send[cursor++];
          const { file } = entries[item.sourceIndex];
          const res = await this.executeOneUpload(sid, item.path, file, item.ensureParent, void 0, batchGen);
          if (res === "done") uploaded += 1;
          else if (res === "cancelled") cancelled += 1;
          else {
            failed += 1;
            if (!firstError) firstError = res;
          }
        }
      });
      await Promise.all(workers);
      cancelled += send.length - cursor;
      if (failed === 0 && cancelled === 0) {
        this.deps.toast(`\u5DF2\u4E0A\u4F20 ${uploaded} \u4E2A\u6587\u4EF6`);
        return;
      }
      if (failed === 0 && cancelled > 0) {
        this.deps.toast(uploaded > 0 ? `\u5DF2\u4E0A\u4F20 ${uploaded} \u4E2A\uFF0C\u5DF2\u53D6\u6D88 ${cancelled} \u4E2A` : "\u4E0A\u4F20\u5DF2\u53D6\u6D88");
        return;
      }
      this.deps.toast(uploaded > 0 ? `${firstError}\uFF08${uploaded} \u4E2A\u5DF2\u4E0A\u4F20\uFF0C${failed} \u4E2A\u5931\u8D25\uFF09` : firstError, "error");
    }
    async executeOneUpload(sid, remotePath, file, ensureParent, resumeId, batchGen) {
      if (file.size >= PARALLEL_UPLOAD_THRESHOLD_BYTES) {
        return this.uploadLargeChunked(sid, remotePath, file, ensureParent, resumeId, batchGen);
      }
      const localKey = `local-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      const controller = new AbortController();
      this.activeUploads.set(localKey, { controller, sid, path: remotePath });
      try {
        await webApi.sftpUploadFile(sid, remotePath, file, { signal: controller.signal, ensureParent });
        return "done";
      } catch (err) {
        if (controller.signal.aborted || this.batchCancelGen !== batchGen) {
          return "cancelled";
        }
        const msg = err instanceof Error ? err.message : "\u4E0A\u4F20\u5931\u8D25";
        this.recordFailedUploadFallback(sid, remotePath, file, ensureParent, msg, void 0);
        return msg;
      } finally {
        this.activeUploads.delete(localKey);
      }
    }
    async uploadLargeChunked(sid, remotePath, file, ensureParent, resumeId, batchGen) {
      const controller = new AbortController();
      let uploadId = resumeId;
      try {
        const init = await webApi.sftpUploadInit(sid, {
          path: remotePath,
          total: file.size,
          ensureParent,
          resumeId
        });
        uploadId = init.uploadId;
        this.activeUploads.set(uploadId, { controller, uploadId, sid, path: remotePath });
        const plan = computeChunkPlan(file.size, init.chunkSize, init.completedOffsets);
        let idx = 0;
        let chunkErr = null;
        const runWorker = async () => {
          while (idx < plan.length && !chunkErr && !controller.signal.aborted && this.batchCancelGen === batchGen) {
            const slice = plan[idx++];
            const blob = file.slice(slice.offset, slice.offset + slice.size);
            let lastErr = null;
            for (let attempt = 0; attempt < 3; attempt++) {
              if (controller.signal.aborted || this.batchCancelGen !== batchGen) return;
              try {
                await webApi.sftpUploadChunk(sid, uploadId, slice.offset, blob, controller.signal);
                lastErr = null;
                break;
              } catch (err) {
                lastErr = err instanceof Error ? err : new Error("\u5206\u7247\u4E0A\u4F20\u5931\u8D25");
                if (controller.signal.aborted) return;
                await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
              }
            }
            if (lastErr) {
              chunkErr = lastErr;
              return;
            }
          }
        };
        const concurrency = Math.min(DEFAULT_PARALLEL_UPLOAD_CONCURRENCY, Math.max(1, plan.length));
        await Promise.all(Array.from({ length: concurrency }, () => runWorker()));
        if (controller.signal.aborted || this.batchCancelGen !== batchGen) {
          if (uploadId) void webApi.sftpUploadAbort(sid, uploadId);
          return "cancelled";
        }
        if (chunkErr) throw chunkErr;
        await webApi.sftpUploadComplete(sid, uploadId);
        this.retryableUploads.delete(uploadId);
        return "done";
      } catch (err) {
        if (controller.signal.aborted || this.batchCancelGen !== batchGen) {
          if (uploadId) void webApi.sftpUploadAbort(sid, uploadId);
          return "cancelled";
        }
        const msg = err instanceof Error ? err.message : "\u5927\u6587\u4EF6\u4E0A\u4F20\u5931\u8D25";
        this.recordFailedUploadFallback(sid, remotePath, file, ensureParent, msg, uploadId);
        return msg;
      } finally {
        if (uploadId) this.activeUploads.delete(uploadId);
      }
    }
    /** 确保即使在初始化或网络阶段提前失败，传输中心也一定展示明确错误卡片与可重试入口。 */
    recordFailedUploadFallback(sid, remotePath, file, ensureParent, errorMsg, resumeId) {
      if (resumeId) {
        const existing = this.transfers.get(resumeId);
        if (existing) {
          this.transfers.set(resumeId, { ...existing, status: "error", error: errorMsg });
        } else {
          this.transfers.set(resumeId, {
            id: resumeId,
            sessionId: sid,
            direction: "upload",
            filename: file.name,
            remotePath,
            transferred: 0,
            total: file.size,
            status: "error",
            error: errorMsg
          });
        }
        this.retryableUploads.set(resumeId, { sid, path: remotePath, file, ensureParent, resumeId });
        this.renderTransfers();
        return;
      }
      for (const [id, task] of Array.from(this.transfers.entries()).reverse()) {
        if (task.direction === "upload" && task.sessionId === sid && task.remotePath === remotePath) {
          if (task.status !== "error") {
            this.transfers.set(id, { ...task, status: "error", error: errorMsg });
          }
          this.retryableUploads.set(id, { sid, path: remotePath, file, ensureParent });
          this.renderTransfers();
          return;
        }
      }
      const localId = `upload-err-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      this.transfers.set(localId, {
        id: localId,
        sessionId: sid,
        direction: "upload",
        filename: file.name,
        remotePath,
        transferred: 0,
        total: file.size,
        status: "error",
        error: errorMsg
      });
      this.retryableUploads.set(localId, { sid, path: remotePath, file, ensureParent });
      this.renderTransfers();
    }
    cancelOneTransfer(taskId) {
      const task = this.transfers.get(taskId);
      void webApi.cancelTransfer(taskId);
      const activeById = this.activeUploads.get(taskId);
      if (activeById) {
        activeById.controller.abort();
        if (activeById.uploadId) void webApi.sftpUploadAbort(activeById.sid, activeById.uploadId);
        return;
      }
      if (task && task.direction === "upload") {
        for (const entry of this.activeUploads.values()) {
          if (entry.sid === task.sessionId && entry.path === task.remotePath) {
            entry.controller.abort();
          }
        }
      }
    }
    cancelAllTransfers() {
      this.batchCancelGen += 1;
      for (const entry of this.activeUploads.values()) {
        entry.controller.abort();
        if (entry.uploadId) void webApi.sftpUploadAbort(entry.sid, entry.uploadId);
      }
      for (const task of this.transfers.values()) {
        if (task.status === "running") void webApi.cancelTransfer(task.id);
      }
    }
    async retryTransferTask(taskId) {
      const up = this.retryableUploads.get(taskId);
      if (up) {
        const res = await this.executeOneUpload(up.sid, up.path, up.file, up.ensureParent, up.resumeId, this.batchCancelGen);
        if (res === "done") this.deps.toast(`\u91CD\u8BD5\u4E0A\u4F20\u6210\u529F: ${up.file.name}`);
        else if (res !== "cancelled") this.deps.toast(res, "error");
        return;
      }
      const dl = this.retryableDownloads.get(taskId);
      if (dl) {
        try {
          const started = await webApi.sftpDownloadToDisk(dl.sid, dl.remotePath, dl.kind, dl.opts);
          this.retryableDownloads.delete(taskId);
          this.retryableDownloads.set(started.tid, dl);
          this.transfers.delete(taskId);
          this.renderTransfers();
        } catch (err) {
          this.deps.toast(err instanceof Error ? err.message : "\u91CD\u8BD5\u4E0B\u8F7D\u5931\u8D25", "error");
        }
      }
    }
    async pickAndSaveDownloadDir() {
      try {
        const picked = await webApi.pickLocalDir(this.effectiveDownloadDir || void 0);
        if (picked.cancelled || !picked.path) return;
        const saved = await webApi.updateSettings({ downloadDir: picked.path });
        const eff = saved.effectiveDownloadDir || saved.downloadDir || picked.path;
        this.setDownloadDir(eff);
        this.deps.onDownloadDirUpdated?.(saved.downloadDir ?? picked.path, eff);
        this.deps.toast(`\u4E0B\u8F7D\u76EE\u5F55\u5DF2\u8BBE\u4E3A: ${eff}`);
      } catch (err) {
        this.deps.toast(err instanceof Error ? err.message : "\u4FEE\u6539\u4E0B\u8F7D\u76EE\u5F55\u5931\u8D25", "error");
      }
    }
    async openLocalTarget(filePath, reveal) {
      try {
        await webApi.openLocalFile(filePath, reveal);
      } catch (err) {
        this.deps.toast(err instanceof Error ? err.message : "\u65E0\u6CD5\u6253\u5F00\u672C\u5730\u8DEF\u5F84", "error");
      }
    }
    formatTaskStatus(t) {
      if (t.status === "done") return "\u5DF2\u5B8C\u6210";
      if (t.status === "cancelled") return "\u5DF2\u53D6\u6D88";
      if (t.status === "error") return t.error ? `\u5931\u8D25: ${t.error.slice(0, 26)}` : "\u5931\u8D25";
      const parts = [];
      if (t.total > 0) {
        const pct = Math.min(100, Math.round(t.transferred / t.total * 100));
        parts.push(`${pct}%`);
      } else {
        parts.push(formatBytes(t.transferred || 0));
      }
      if (t.speedBps && t.speedBps > 0) {
        parts.push(formatSpeed(t.speedBps));
        if (t.total > t.transferred) {
          const eta = formatEta(t.total - t.transferred, t.speedBps);
          if (eta) parts.push(eta);
        }
      }
      return parts.join(" \xB7 ");
    }
    renderTransfers() {
      const all = Array.from(this.transfers.values()).reverse();
      const summary = summarizeTransfers(all);
      if (this.navTransferBtn) {
        this.navTransferBtn.classList.toggle("has-active", summary.running > 0);
      }
      if (this.navTransferBadge) {
        const showCount = summary.running > 0 ? summary.running : summary.total;
        this.navTransferBadge.classList.toggle("hidden", showCount === 0);
        this.navTransferBadge.classList.toggle("idle", summary.running === 0);
        this.navTransferBadge.textContent = String(showCount);
      }
      if (this.transferPopoverSpeed) {
        const showSpd = summary.running > 0 && summary.totalSpeedBps > 0;
        this.transferPopoverSpeed.classList.toggle("hidden", !showSpd);
        if (showSpd) this.transferPopoverSpeed.textContent = formatSpeed(summary.totalSpeedBps);
      }
      const setCount = (id, val) => {
        const el = document.getElementById(id);
        if (el) el.textContent = String(val);
      };
      setCount("tx-count-all", summary.total);
      setCount("tx-count-download", summary.downloads);
      setCount("tx-count-upload", summary.uploads);
      if (summary.running > 0) {
        const spd = summary.totalSpeedBps > 0 ? ` \xB7 ${formatSpeed(summary.totalSpeedBps)}` : "";
        this.txSumEl.textContent = `\u21C5 \u4F20\u8F93\u4E2D (${summary.running})${spd}`;
      } else if (summary.total > 0) {
        this.txSumEl.textContent = `\u21C5 \u6700\u8FD1\u4F20\u8F93 (${summary.total})`;
      } else {
        this.txSumEl.textContent = "\u6CA1\u6709\u6B63\u5728\u4F20\u8F93\u7684\u6587\u4EF6";
      }
      this.txListEl.textContent = "";
      for (const t of all.slice(0, 4)) {
        const pill = document.createElement("span");
        pill.className = `tx-pill mono status-${t.status}`;
        pill.title = t.error || t.localPath || t.remotePath;
        pill.addEventListener("click", () => this.setTransferPanelOpen(true));
        const text = document.createElement("span");
        text.textContent = `${t.direction === "upload" ? "\u2191" : "\u2193"} ${t.filename} \xB7 ${this.formatTaskStatus(t)}`;
        pill.appendChild(text);
        if (t.parallel && t.parallel > 1 && t.status === "running") {
          const badge = document.createElement("span");
          badge.className = "tx-badge-parallel";
          badge.textContent = `\xD7${t.parallel}`;
          pill.appendChild(badge);
        }
        if (t.status === "running") {
          const cancel = document.createElement("button");
          cancel.type = "button";
          cancel.className = "tx-action-btn tx-action-danger";
          cancel.textContent = "\xD7";
          cancel.title = "\u53D6\u6D88\u4F20\u8F93";
          cancel.addEventListener("click", (e) => {
            e.stopPropagation();
            this.cancelOneTransfer(t.id);
          });
          pill.appendChild(cancel);
        } else if (t.status === "done" && t.direction === "download" && t.localPath) {
          const openBtn = document.createElement("button");
          openBtn.type = "button";
          openBtn.className = "tx-action-btn tx-action-primary";
          openBtn.textContent = "\u6253\u5F00";
          openBtn.addEventListener("click", (e) => {
            e.stopPropagation();
            void this.openLocalTarget(t.localPath, false);
          });
          pill.appendChild(openBtn);
        }
        this.txListEl.appendChild(pill);
      }
      this.renderTransferPopoverList(all);
    }
    renderTransferPopoverList(all) {
      if (!this.transferPopoverList) return;
      const filtered = filterTransferTasks(all, this.transferFilter);
      this.transferPopoverList.textContent = "";
      if (!filtered.length) {
        const empty = document.createElement("div");
        empty.className = "tx-empty";
        empty.textContent = this.transferFilter === "download" ? "\u6682\u65E0\u4E0B\u8F7D\u8BB0\u5F55" : this.transferFilter === "upload" ? "\u6682\u65E0\u4E0A\u4F20\u8BB0\u5F55" : "\u6682\u65E0\u4E0A\u4F20\u6216\u4E0B\u8F7D\u8BB0\u5F55\uFF0C\u62D6\u62FD\u6587\u4EF6\u6216\u70B9\u51FB\u4E0B\u8F7D\u5373\u53EF\u5F00\u59CB\u3002";
        this.transferPopoverList.appendChild(empty);
        return;
      }
      for (const t of filtered) {
        const card = document.createElement("div");
        card.className = `tx-card status-${t.status}`;
        const top = document.createElement("div");
        top.className = "tx-card-top";
        const dirBadge = document.createElement("span");
        dirBadge.className = `tx-dir-badge ${t.direction}`;
        dirBadge.textContent = t.direction === "download" ? "\u2193" : "\u2191";
        const info = document.createElement("div");
        info.className = "tx-card-info";
        const nameRow = document.createElement("div");
        nameRow.className = "tx-card-name-row";
        const nameEl = document.createElement("span");
        nameEl.className = "tx-card-name mono";
        nameEl.textContent = t.filename;
        nameEl.title = t.filename;
        nameRow.appendChild(nameEl);
        if (t.parallel && t.parallel > 1) {
          const pBadge = document.createElement("span");
          pBadge.className = "tx-badge-parallel mono";
          pBadge.textContent = `\xD7${t.parallel}`;
          nameRow.appendChild(pBadge);
        }
        const sub = document.createElement("div");
        sub.className = `tx-card-sub mono${t.error ? " is-error" : ""}`;
        const displayPath = t.error ? t.error : t.localPath || t.remotePath;
        sub.textContent = displayPath;
        sub.title = displayPath;
        info.append(nameRow, sub);
        const ops = document.createElement("div");
        ops.className = "tx-card-ops";
        if (t.status === "running") {
          const cancelBtn = document.createElement("button");
          cancelBtn.type = "button";
          cancelBtn.className = "tx-action-btn tx-action-danger";
          cancelBtn.textContent = "\u53D6\u6D88";
          cancelBtn.addEventListener("click", () => this.cancelOneTransfer(t.id));
          ops.appendChild(cancelBtn);
        } else if (t.status === "done" && t.direction === "download" && t.localPath) {
          const openBtn = document.createElement("button");
          openBtn.type = "button";
          openBtn.className = "tx-action-btn tx-action-primary";
          openBtn.textContent = "\u6253\u5F00\u6587\u4EF6";
          openBtn.addEventListener("click", () => void this.openLocalTarget(t.localPath, false));
          const revealBtn = document.createElement("button");
          revealBtn.type = "button";
          revealBtn.className = "tx-action-btn";
          revealBtn.textContent = "\u5B9A\u4F4D";
          revealBtn.title = "\u5728\u6587\u4EF6\u8D44\u6E90\u7BA1\u7406\u5668\u4E2D\u5B9A\u4F4D\u8BE5\u6587\u4EF6";
          revealBtn.addEventListener("click", () => void this.openLocalTarget(t.localPath, true));
          ops.append(openBtn, revealBtn);
        } else if ((t.status === "error" || t.status === "cancelled") && (this.retryableUploads.has(t.id) || this.retryableDownloads.has(t.id))) {
          const retryBtn = document.createElement("button");
          retryBtn.type = "button";
          retryBtn.className = "tx-action-btn tx-action-primary";
          retryBtn.textContent = "\u91CD\u8BD5";
          retryBtn.addEventListener("click", () => void this.retryTransferTask(t.id));
          ops.appendChild(retryBtn);
        }
        top.append(dirBadge, info, ops);
        const track = document.createElement("div");
        track.className = "tx-progress-track";
        const fill = document.createElement("div");
        const pct = t.status === "done" ? 100 : t.total > 0 ? Math.min(100, Math.round(t.transferred / t.total * 100)) : 0;
        fill.className = `tx-progress-fill ${t.status}`;
        fill.style.width = `${pct}%`;
        track.appendChild(fill);
        const meta = document.createElement("div");
        meta.className = "tx-card-meta mono";
        const sizeSpan = document.createElement("span");
        sizeSpan.textContent = t.total > 0 ? `${formatBytes(t.transferred)} / ${formatBytes(t.total)}` : formatBytes(t.transferred || 0);
        const statusSpan = document.createElement("span");
        statusSpan.className = t.status === "done" ? "tx-status-done" : t.status === "error" ? "tx-status-error" : "";
        statusSpan.textContent = this.formatTaskStatus(t);
        meta.append(sizeSpan, statusSpan);
        card.append(top, track, meta);
        this.transferPopoverList.appendChild(card);
      }
    }
    async collectDroppedFiles(dt) {
      if (!dt) return [];
      const items = dt.items;
      const withEntry = items && Array.from(items).filter((i) => typeof i.webkitGetAsEntry === "function");
      if (!withEntry || !withEntry.length) {
        return Array.from(dt.files ?? []).map((file) => ({ file }));
      }
      const out = [];
      const walk = async (entry, prefix) => {
        if (entry.isFile && entry.file) {
          const file = await new Promise((resolve) => {
            entry.file((f) => resolve(f), () => resolve(null));
          });
          if (file) out.push({ file, relativePath: prefix ? `${prefix}/${file.name}` : void 0 });
        } else if (entry.isDirectory && entry.createReader) {
          const reader = entry.createReader();
          const nextPrefix = prefix ? `${prefix}/${entry.name}` : entry.name;
          while (true) {
            const batch = await new Promise((resolve) => {
              reader.readEntries((list) => resolve(list), () => resolve([]));
            });
            if (!batch.length) break;
            for (const child of batch) await walk(child, nextPrefix);
          }
        }
      };
      const roots = [];
      for (const item of withEntry) {
        const entry = item.webkitGetAsEntry?.();
        if (entry) roots.push(entry);
      }
      for (const root of roots) await walk(root, "");
      return out;
    }
    bindEvents() {
      document.getElementById("sftp-sync-term")?.addEventListener("click", () => {
        this.deps.onSyncTerminalPwd?.(this.currentDir);
      });
      document.getElementById("sftp-up")?.addEventListener("click", () => {
        const parts = this.currentDir.split("/").filter(Boolean);
        parts.pop();
        void this.load(`/${parts.join("/")}`);
      });
      this.editPathBtn?.addEventListener("click", () => this.showPathInput(true));
      this.breadcrumbsEl?.addEventListener("dblclick", () => this.showPathInput(true));
      this.pathInput?.addEventListener("keydown", (e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          void this.load(this.pathInput.value);
        } else if (e.key === "Escape") {
          this.pathInput.value = this.currentDir;
          this.showPathInput(false);
        }
      });
      this.goBtn?.addEventListener("click", () => {
        void this.load(this.pathInput.value);
      });
      document.getElementById("sftp-refresh")?.addEventListener("click", () => {
        this.invalidateCache(this.currentDir);
        void this.load(this.currentDir, "notify", true);
      });
      document.getElementById("sftp-mkdir")?.addEventListener("click", async () => {
        const sid = this.deps.getActiveSshId();
        const dir = this.currentDir;
        const name = await this.deps.promptText("\u65B0\u5EFA\u8FDC\u7A0B\u76EE\u5F55\u540D");
        if (!sid || !name) return;
        if (name.includes("/") || name.includes("\\")) {
          this.deps.toast("\u76EE\u5F55\u540D\u91CC\u4E0D\u80FD\u5E26\u659C\u6760", "error");
          return;
        }
        try {
          await webApi.sftpMkdir(sid, `${dir === "/" ? "" : dir}/${name}`);
          this.invalidateCache(dir);
          await this.load(dir, "notify", true);
        } catch (err) {
          this.deps.toast(err instanceof Error ? err.message : "\u65B0\u5EFA\u76EE\u5F55\u5931\u8D25", "error");
        }
      });
      this.archiveCurrentBtn?.addEventListener("click", () => void this.triggerArchiveDownload(this.currentDir, true));
      this.archiveFastBtn?.addEventListener("click", () => void this.triggerArchiveDownload(this.currentDir, false));
      this.selectAllEl?.addEventListener("change", () => {
        if (this.selectAllEl?.checked) {
          for (const e of this.visibleEntries()) this.selectedPaths.add(e.path);
        } else {
          this.selectedPaths.clear();
        }
        this.applyFilter();
      });
      document.getElementById("sftp-batch-targz")?.addEventListener("click", () => void this.downloadSelectedItems(true));
      document.getElementById("sftp-batch-tar")?.addEventListener("click", () => void this.downloadSelectedItems(false));
      document.getElementById("sftp-batch-delete")?.addEventListener("click", () => void this.deleteSelectedItems());
      document.getElementById("sftp-batch-clear")?.addEventListener("click", () => {
        this.selectedPaths.clear();
        this.applyFilter();
      });
      this.txSumEl?.addEventListener("click", (e) => {
        e.stopPropagation();
        this.setTransferPanelOpen(!this.transferPanelOpen);
      });
      this.navTransferBtn?.addEventListener("click", (e) => {
        e.stopPropagation();
        this.setTransferPanelOpen(!this.transferPanelOpen);
      });
      this.transferPopover?.addEventListener("click", (e) => e.stopPropagation());
      document.getElementById("transfer-popover-close")?.addEventListener("click", () => this.setTransferPanelOpen(false));
      document.getElementById("transfer-dir-change")?.addEventListener("click", () => void this.pickAndSaveDownloadDir());
      document.getElementById("transfer-dir-open")?.addEventListener("click", () => {
        void webApi.openDownloadDir().catch((err) => this.deps.toast(err instanceof Error ? err.message : "\u65E0\u6CD5\u6253\u5F00\u4E0B\u8F7D\u76EE\u5F55", "error"));
      });
      for (const tabId of ["tx-tab-all", "tx-tab-download", "tx-tab-upload"]) {
        document.getElementById(tabId)?.addEventListener("click", () => {
          const btn = document.getElementById(tabId);
          const filter = btn?.dataset.txFilter || "all";
          this.transferFilter = filter;
          for (const id of ["tx-tab-all", "tx-tab-download", "tx-tab-upload"]) {
            const el = document.getElementById(id);
            const active = id === tabId;
            el?.classList.toggle("active", active);
            el?.setAttribute("aria-selected", String(active));
          }
          this.renderTransfers();
        });
      }
      document.getElementById("transfer-cancel-all")?.addEventListener("click", () => this.cancelAllTransfers());
      document.getElementById("transfer-clear-done")?.addEventListener("click", () => {
        for (const [id, task] of Array.from(this.transfers.entries())) {
          if (task.status !== "running") {
            this.transfers.delete(id);
            this.retryableUploads.delete(id);
            this.retryableDownloads.delete(id);
          }
        }
        this.renderTransfers();
      });
      const fileInput = document.getElementById("sftp-file-input");
      const folderInput = document.getElementById("sftp-folder-input");
      document.getElementById("sftp-upload")?.addEventListener("click", () => fileInput.click());
      document.getElementById("sftp-upload-folder")?.addEventListener("click", () => folderInput?.click());
      fileInput.addEventListener("change", () => {
        void this.uploadFiles(fileInput.files);
        fileInput.value = "";
      });
      folderInput?.addEventListener("change", () => {
        void this.uploadFiles(folderInput.files);
        folderInput.value = "";
      });
      let dragCounter = 0;
      this.wrapEl.addEventListener("dragenter", (e) => {
        e.preventDefault();
        dragCounter++;
        if (this.dragOverlay) {
          if (this.dragTarget) this.dragTarget.textContent = this.currentDir;
          this.dragOverlay.classList.remove("hidden");
        }
      });
      this.wrapEl.addEventListener("dragover", (e) => {
        e.preventDefault();
        if (e.dataTransfer) e.dataTransfer.dropEffect = "copy";
        if (this.dragOverlay && this.dragOverlay.classList.contains("hidden")) {
          if (this.dragTarget) this.dragTarget.textContent = this.currentDir;
          this.dragOverlay.classList.remove("hidden");
        }
      });
      this.wrapEl.addEventListener("dragleave", (e) => {
        e.preventDefault();
        dragCounter--;
        if (dragCounter <= 0) {
          dragCounter = 0;
          this.dragOverlay?.classList.add("hidden");
        }
      });
      this.wrapEl.addEventListener("drop", (e) => {
        e.preventDefault();
        dragCounter = 0;
        this.dragOverlay?.classList.add("hidden");
        void (async () => {
          const dropped = await this.collectDroppedFiles(e.dataTransfer);
          if (dropped.length) await this.uploadPreparedFiles(dropped);
        })();
      });
      this.editorContent.addEventListener("input", () => {
        this.updateEditorGutter();
        this.checkEditorDirty();
        this.updateEditorCursorInfo();
      });
      this.editorContent.addEventListener("scroll", () => {
        if (this.editorGutter) this.editorGutter.scrollTop = this.editorContent.scrollTop;
      });
      this.editorContent.addEventListener("click", () => this.updateEditorCursorInfo());
      this.editorContent.addEventListener("keyup", () => this.updateEditorCursorInfo());
      this.editorContent.addEventListener("keydown", (e) => {
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
          e.preventDefault();
          void this.saveEditorContent();
        } else if (e.key === "Tab") {
          e.preventDefault();
          const start = this.editorContent.selectionStart;
          const end = this.editorContent.selectionEnd;
          const val = this.editorContent.value;
          if (start === end) {
            this.editorContent.value = val.substring(0, start) + "  " + val.substring(end);
            this.editorContent.selectionStart = this.editorContent.selectionEnd = start + 2;
          } else {
            const before = val.substring(0, start);
            const after = val.substring(end);
            const lineStart = before.lastIndexOf("\n") + 1;
            const fullBlock = val.substring(lineStart, end);
            const lines = fullBlock.split("\n");
            if (e.shiftKey) {
              const outdented = lines.map((l) => l.startsWith("  ") ? l.slice(2) : l.startsWith(" ") ? l.slice(1) : l).join("\n");
              this.editorContent.value = val.substring(0, lineStart) + outdented + after;
              this.editorContent.selectionStart = start;
              this.editorContent.selectionEnd = lineStart + outdented.length;
            } else {
              const indented = lines.map((l) => "  " + l).join("\n");
              this.editorContent.value = val.substring(0, lineStart) + indented + after;
              this.editorContent.selectionStart = start + 2;
              this.editorContent.selectionEnd = lineStart + indented.length;
            }
          }
          this.updateEditorGutter();
          this.checkEditorDirty();
          this.updateEditorCursorInfo();
        } else if (e.key === "Escape") {
          e.preventDefault();
          void this.handleCloseEditor();
        }
      });
      this.editorMaximizeBtn?.addEventListener("click", () => {
        const isMax = this.editorDlg.classList.toggle("maximized");
        if (this.editorMaximizeBtn) {
          this.editorMaximizeBtn.textContent = isMax ? "\u2750 \u8FD8\u539F" : "\u26F6 \u6700\u5927\u5316";
        }
      });
      this.editorReloadBtn?.addEventListener("click", () => {
        if (!this.editingPath) return;
        const path = this.editingPath;
        void (async () => {
          if (this.isEditorDirty) {
            const ok = await this.deps.confirm("\u91CD\u65B0\u8F7D\u5165\u8FD9\u4E2A\u6587\u4EF6\uFF1F", "\u672A\u4FDD\u5B58\u7684\u4FEE\u6539\u4F1A\u88AB\u8FDC\u7AEF\u5185\u5BB9\u8986\u76D6\u3002", "\u91CD\u65B0\u8F7D\u5165");
            if (!ok) return;
          }
          await this.openEditor(path);
        })();
      });
      this.editorDlg.addEventListener("cancel", (event) => {
        event.preventDefault();
        void this.handleCloseEditor();
      });
      document.getElementById("cancel-editor")?.addEventListener("click", () => void this.handleCloseEditor());
      this.closeEditorBtn?.addEventListener("click", () => void this.handleCloseEditor());
      document.getElementById("editor-form")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        const ok = await this.saveEditorContent();
        if (ok) this.finishEditor();
      });
      this.filterInput?.addEventListener("input", () => {
        this.filterQuery = this.filterInput?.value.trim() ?? "";
        window.clearTimeout(this.filterTimer);
        const filterDelayMs = 100;
        this.filterTimer = window.setTimeout(() => this.applyFilter(), filterDelayMs);
      });
      this.filterInput?.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          if (this.filterInput) this.filterInput.value = "";
          window.clearTimeout(this.filterTimer);
          this.filterQuery = "";
          this.applyFilter();
          this.filterInput?.blur();
        }
      });
      document.getElementById("th-sort-name")?.addEventListener("click", () => this.setSort("name"));
      document.getElementById("th-sort-size")?.addEventListener("click", () => this.setSort("size"));
      document.getElementById("th-sort-mtime")?.addEventListener("click", () => this.setSort("mtime"));
      this.wrapEl.addEventListener("contextmenu", (e) => {
        const target = e.target;
        if (target?.closest("thead")) return;
        e.preventDefault();
        this.openBlankContextMenu(e.clientX, e.clientY);
      });
      document.getElementById("ctx-file-open")?.addEventListener("click", () => {
        const entry = this.activeContextEntry;
        this.closeContextMenus();
        if (!entry) return;
        if (entry.kind === "dir") {
          void this.load(entry.path);
        } else if (entry.kind === "file") {
          void this.openEditor(entry.path);
        } else {
          void this.openSymlink(entry.path);
        }
      });
      document.getElementById("ctx-file-download")?.addEventListener("click", () => {
        const entry = this.activeContextEntry;
        this.closeContextMenus();
        if (!entry) return;
        if (entry.kind === "dir") {
          void this.triggerArchiveDownload(entry.path);
        } else {
          void this.triggerDownload(entry.path);
        }
      });
      document.getElementById("ctx-file-copy-path")?.addEventListener("click", () => {
        const entry = this.activeContextEntry;
        this.closeContextMenus();
        if (!entry) return;
        void navigator.clipboard.writeText(entry.path);
        this.deps.toast(`\u5DF2\u590D\u5236\u8DEF\u5F84: ${entry.path}`);
      });
      document.getElementById("ctx-file-copy-name")?.addEventListener("click", () => {
        const entry = this.activeContextEntry;
        this.closeContextMenus();
        if (!entry) return;
        void navigator.clipboard.writeText(entry.name);
        this.deps.toast(`\u5DF2\u590D\u5236\u6587\u4EF6\u540D: ${entry.name}`);
      });
      document.getElementById("ctx-file-rename")?.addEventListener("click", () => {
        const entry = this.activeContextEntry;
        this.closeContextMenus();
        if (entry) void this.renameItem(entry);
      });
      document.getElementById("ctx-file-chmod")?.addEventListener("click", () => {
        const entry = this.activeContextEntry;
        this.closeContextMenus();
        if (entry) void this.chmodItem(entry);
      });
      document.getElementById("ctx-file-delete")?.addEventListener("click", () => {
        const entry = this.activeContextEntry;
        this.closeContextMenus();
        if (entry) void this.deleteItem(entry);
      });
      document.getElementById("ctx-blank-mkdir")?.addEventListener("click", () => {
        this.closeContextMenus();
        document.getElementById("sftp-mkdir")?.click();
      });
      document.getElementById("ctx-blank-upload")?.addEventListener("click", () => {
        this.closeContextMenus();
        fileInput.click();
      });
      document.getElementById("ctx-blank-refresh")?.addEventListener("click", () => {
        this.closeContextMenus();
        this.invalidateCache(this.currentDir);
        void this.load(this.currentDir, "notify", true);
      });
      document.getElementById("ctx-blank-copy-path")?.addEventListener("click", () => {
        this.closeContextMenus();
        void navigator.clipboard.writeText(this.currentDir);
        this.deps.toast(`\u5DF2\u590D\u5236\u5F53\u524D\u8DEF\u5F84: ${this.currentDir}`);
      });
      if (typeof document !== "undefined" && typeof document.addEventListener === "function") {
        document.addEventListener("click", (e) => {
          this.closeContextMenus();
          const target = e.target;
          if (this.transferPanelOpen && target && !this.navTransferWrap?.contains(target)) {
            this.setTransferPanelOpen(false);
          }
        });
        document.addEventListener("keydown", (e) => {
          if (e.key === "Escape") {
            this.closeContextMenus();
            if (this.transferPanelOpen) this.setTransferPanelOpen(false);
            return;
          }
          const sftpPanel = document.getElementById("view-sftp");
          const activeEl = document.activeElement;
          const inTerminal = Boolean(activeEl?.closest("#view-terminal, .xterm"));
          const isSftpVisible = Boolean(
            sftpPanel && (sftpPanel.offsetParent !== null || document.querySelector(".app")?.getAttribute("data-view") === "sftp")
          );
          if (!isSftpVisible || inTerminal) return;
          const isInputActive = activeEl && (activeEl.tagName === "INPUT" || activeEl.tagName === "TEXTAREA" || Boolean(activeEl.closest("dialog[open]")));
          if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f") {
            if (!activeEl?.closest("dialog[open]") && this.filterInput && !this.filterInput.disabled) {
              e.preventDefault();
              this.filterInput.focus();
              this.filterInput.select();
            }
            return;
          }
          if (!isInputActive) {
            if (e.key === "Backspace" || e.altKey && e.key === "ArrowUp") {
              e.preventDefault();
              const parts = this.currentDir.split("/").filter(Boolean);
              parts.pop();
              void this.load(`/${parts.join("/")}`);
            } else if (e.key === "F5" || e.ctrlKey && e.key.toLowerCase() === "r") {
              e.preventDefault();
              this.invalidateCache(this.currentDir);
              void this.load(this.currentDir, "notify", true);
            }
          }
        });
      }
    }
  };

  // src/renderer/monitor-panel.ts
  var MonitorAndToolsController = class {
    constructor(deps) {
      this.deps = deps;
      this.bindDialogs();
    }
    cpuEl = document.getElementById("mon-cpu");
    cpuBar = document.getElementById("mon-cpu-bar");
    memEl = document.getElementById("mon-mem");
    memBar = document.getElementById("mon-mem-bar");
    swapEl = document.getElementById("mon-swap");
    swapBar = document.getElementById("mon-swap-bar");
    rxEl = document.getElementById("mon-rx");
    txEl = document.getElementById("mon-tx");
    diskReadEl = document.getElementById("mon-disk-read");
    diskWriteEl = document.getElementById("mon-disk-write");
    loadEl = document.getElementById("mon-load");
    loadDetailEl = document.getElementById("mon-load-detail");
    hostEl = document.getElementById("mon-host");
    disksEl = document.getElementById("mon-disks");
    procsEl = document.getElementById("mon-procs");
    historyEl = document.getElementById("history-list");
    historyQuery = "";
    historyTicket = 0;
    historyReady = false;
    tunnelDialogOpen = false;
    renderMetrics(metrics, mode = metrics ? "live" : "idle") {
      const bento = document.getElementById("mon-bento");
      const note = document.getElementById("mon-note");
      const idle = mode !== "live";
      bento?.classList.toggle("idle", idle);
      if (note) note.hidden = mode === "live";
      if (mode === "sampling" && note) note.textContent = "\u6B63\u5728\u91C7\u6837\u2026";
      if (mode === "idle" && note) note.textContent = "\u6253\u5F00 SSH \u4F1A\u8BDD\u540E\u81EA\u52A8\u91C7\u6837\u3002";
      if (!metrics) {
        this.hostEl.textContent = mode === "sampling" ? "\u91C7\u6837\u4E2D" : "\u7A7A\u95F2";
        this.cpuEl.textContent = "\u2014";
        this.cpuBar.style.width = "0%";
        this.memEl.textContent = "\u2014";
        this.memBar.style.width = "0%";
        this.swapEl.textContent = "\u2014";
        this.swapBar.style.width = "0%";
        this.rxEl.textContent = "\u2014";
        this.txEl.textContent = "\u2014";
        if (this.diskReadEl) this.diskReadEl.textContent = "\u2014";
        if (this.diskWriteEl) this.diskWriteEl.textContent = "\u2014";
        this.loadEl.textContent = "\u2014";
        if (this.loadDetailEl) this.loadDetailEl.textContent = "1m / 5m / 15m";
        this.disksEl.textContent = "";
        this.procsEl.textContent = "";
        return;
      }
      this.hostEl.textContent = metrics.hostname;
      this.setBar(this.cpuBar, metrics.cpuPercent);
      this.cpuEl.textContent = `${metrics.cpuPercent.toFixed(1)}%`;
      const memPct = metrics.memTotalKb > 0 ? metrics.memUsedKb / metrics.memTotalKb * 100 : 0;
      this.setBar(this.memBar, memPct);
      this.memEl.textContent = `${formatBytes(metrics.memUsedKb * 1024)} / ${formatBytes(metrics.memTotalKb * 1024)}`;
      const swPct = metrics.swapTotalKb > 0 ? metrics.swapUsedKb / metrics.swapTotalKb * 100 : 0;
      this.setBar(this.swapBar, swPct);
      this.swapEl.textContent = metrics.swapTotalKb > 0 ? `${formatBytes(metrics.swapUsedKb * 1024)} / ${formatBytes(metrics.swapTotalKb * 1024)}` : "\u2014";
      this.rxEl.textContent = `${formatBytes(metrics.net.rxBytesPerSec)}/s`;
      this.txEl.textContent = `${formatBytes(metrics.net.txBytesPerSec)}/s`;
      if (this.diskReadEl) {
        this.diskReadEl.textContent = metrics.diskIo ? `${formatBytes(metrics.diskIo.readBytesPerSec)}/s` : "0 B/s";
      }
      if (this.diskWriteEl) {
        this.diskWriteEl.textContent = metrics.diskIo ? `${formatBytes(metrics.diskIo.writeBytesPerSec)}/s` : "0 B/s";
      }
      this.loadEl.textContent = metrics.loadAvg[0].toFixed(2);
      if (this.loadDetailEl) {
        this.loadDetailEl.textContent = `5m: ${metrics.loadAvg[1].toFixed(2)}  15m: ${metrics.loadAvg[2].toFixed(2)}`;
      }
      this.disksEl.textContent = "";
      for (const d of metrics.disks.slice(0, 4)) {
        const row = document.createElement("div");
        row.className = "metric-line";
        const name = document.createElement("span");
        name.className = "metric-name";
        name.textContent = d.mount;
        name.title = `${d.mount} \xB7 ${formatBytes(d.usedKb * 1024)}`;
        const num = document.createElement("span");
        num.className = "metric-num mono";
        num.textContent = `${Math.round(d.usePercent)}%`;
        row.append(name, num);
        this.disksEl.appendChild(row);
      }
      this.procsEl.textContent = "";
      const head = document.createElement("div");
      head.className = "proc-line proc-head";
      const headName = document.createElement("span");
      headName.className = "metric-name";
      headName.textContent = "\u8FDB\u7A0B";
      const headCpu = document.createElement("span");
      headCpu.className = "metric-num";
      headCpu.textContent = "CPU";
      const headMem = document.createElement("span");
      headMem.className = "metric-num";
      headMem.textContent = "\u5185\u5B58";
      head.append(headName, headCpu, headMem);
      this.procsEl.appendChild(head);
      const processes = metrics.processes.slice(0, 8);
      if (!processes.length) {
        const empty = document.createElement("div");
        empty.className = "empty-muted";
        empty.textContent = "\u8FD9\u4E00\u62CD\u6CA1\u6709\u8FDB\u7A0B\u6570\u636E\u3002";
        this.procsEl.appendChild(empty);
        return;
      }
      for (const p of processes) {
        const row = document.createElement("div");
        row.className = "proc-line";
        const name = document.createElement("span");
        name.className = "metric-name";
        name.textContent = p.command;
        name.title = p.command;
        const cpu = document.createElement("span");
        cpu.className = "metric-num mono";
        cpu.textContent = `${p.cpuPercent.toFixed(1)}%`;
        const mem = document.createElement("span");
        mem.className = "metric-num mono";
        mem.textContent = `${p.memPercent.toFixed(1)}%`;
        row.append(name, cpu, mem);
        this.procsEl.appendChild(row);
      }
    }
    setBar(bar, pct) {
      const safe = Math.max(0, Math.min(100, pct));
      bar.style.width = `${safe}%`;
      bar.classList.toggle("danger", safe >= 85);
    }
    async refreshHistory() {
      if (!this.historyEl) return;
      const ticket = ++this.historyTicket;
      try {
        const rows = await webApi.listHistory(this.historyQuery);
        if (!isCurrentGeneration(ticket, this.historyTicket)) return;
        this.historyReady = true;
        this.historyEl.textContent = "";
        if (!rows.length) {
          this.showHistoryNote(historyEmptyText(this.historyQuery));
          return;
        }
        for (const row of rows) {
          const card = document.createElement("div");
          card.className = "history-item";
          card.tabIndex = 0;
          card.title = "\u586B\u5165\u5F53\u524D\u7EC8\u7AEF\uFF0C\u4E0D\u4F1A\u76F4\u63A5\u6267\u884C";
          card.setAttribute("role", "button");
          const meta = document.createElement("div");
          meta.className = "history-meta";
          const metaLeft = document.createElement("div");
          metaLeft.className = "history-meta-left";
          const timeSpan = document.createElement("span");
          timeSpan.className = "history-time";
          timeSpan.textContent = formatHistoryTime(row.at);
          const whereSpan = document.createElement("span");
          whereSpan.className = "history-tag";
          whereSpan.textContent = row.alias || (row.sessionKind === "local" ? "\u672C\u673A" : row.sessionKind);
          metaLeft.append(timeSpan, whereSpan);
          const statusSpan = document.createElement("span");
          if (row.exitCode !== void 0) {
            statusSpan.className = `history-status ${row.exitCode === 0 ? "ok" : "err"}`;
            statusSpan.textContent = row.exitCode === 0 ? "\u6210\u529F" : `\u9000\u51FA ${row.exitCode}`;
          }
          meta.append(metaLeft, statusSpan);
          const copyBtn = document.createElement("button");
          copyBtn.type = "button";
          copyBtn.className = "history-copy-btn";
          copyBtn.title = "\u590D\u5236\u547D\u4EE4\u5230\u526A\u8D34\u677F";
          copyBtn.textContent = "\u{1F4CB} \u590D\u5236";
          copyBtn.addEventListener("click", async (e) => {
            e.stopPropagation();
            try {
              await navigator.clipboard.writeText(row.command);
              this.deps.toast("\u5DF2\u590D\u5236\u547D\u4EE4\u5230\u526A\u8D34\u677F");
            } catch {
              this.deps.toast("\u590D\u5236\u5931\u8D25", "error");
            }
          });
          const cmd = document.createElement("div");
          cmd.className = "history-cmd";
          cmd.textContent = row.command;
          card.append(meta, cmd, copyBtn);
          const fill = () => {
            card.classList.add("card-activated");
            setTimeout(() => card.classList.remove("card-activated"), 250);
            this.deps.onFillCommand(row.command);
          };
          card.addEventListener("click", fill);
          card.addEventListener("keydown", (event) => {
            if (event.key === "Enter" && event.target === card) fill();
          });
          this.historyEl.appendChild(card);
        }
      } catch (err) {
        if (!isCurrentGeneration(ticket, this.historyTicket)) return;
        const message = err instanceof Error ? err.message : "\u547D\u4EE4\u5386\u53F2\u6CA1\u6709\u8BFB\u51FA\u6765";
        if (historyAfterFailedRefresh(this.historyReady) === "keep") {
          this.deps.toast(message, "error");
          return;
        }
        this.showHistoryNote(message);
      }
    }
    showHistoryNote(message) {
      if (!this.historyEl) return;
      this.historyEl.textContent = "";
      const empty = document.createElement("div");
      empty.className = "empty-muted";
      empty.textContent = message;
      this.historyEl.appendChild(empty);
    }
    refreshTunnelsIfOpen() {
      if (this.tunnelDialogOpen) void this.renderTunnels();
    }
    async openTunnelModal() {
      const dlg = document.getElementById("tunnel-dialog");
      const hostSel = document.getElementById("tun-host");
      hostSel.textContent = "";
      for (const h of this.deps.getHosts()) {
        const opt = document.createElement("option");
        opt.value = h.id;
        opt.textContent = `${h.alias} (${h.host})`;
        hostSel.appendChild(opt);
      }
      await this.renderTunnels();
      this.tunnelDialogOpen = true;
      dlg.addEventListener("close", () => {
        this.tunnelDialogOpen = false;
      }, { once: true });
      dlg.showModal();
    }
    async renderTunnels() {
      const rowsEl = document.getElementById("tunnel-rows");
      const runtimes = await webApi.listTunnels();
      rowsEl.textContent = "";
      if (!runtimes.length) {
        const empty = document.createElement("div");
        empty.className = "empty-muted";
        empty.textContent = "\u6682\u65E0\u7AEF\u53E3\u8F6C\u53D1\u89C4\u5219\u3002\u652F\u6301 -L \u672C\u5730\u8F6C\u53D1\u3001-R \u8FDC\u7A0B\u6620\u5C04\u3001-D \u52A8\u6001 SOCKS5\u3002";
        rowsEl.appendChild(empty);
        return;
      }
      for (const r of runtimes) {
        const row = document.createElement("div");
        row.className = "tunnel-row";
        const infoWrap = document.createElement("div");
        infoWrap.className = "tunnel-info-wrap";
        const mainLine = document.createElement("div");
        mainLine.className = "tunnel-main-line mono";
        const dst = r.mode === "socks5" ? "SOCKS5 \u52A8\u6001\u4EE3\u7406" : `${r.remoteHost}:${r.remotePort}`;
        const label = document.createElement("span");
        label.textContent = `${r.active ? "\u{1F7E2}" : "\u26AA"} [${r.mode}] ${r.name} \xB7 ${r.localHost}:${r.localPort} \u2192 ${dst}`;
        mainLine.appendChild(label);
        if (r.ephemeral) {
          const badge = document.createElement("span");
          badge.className = "tunnel-badge-ephemeral";
          badge.textContent = "AI \u4E34\u65F6";
          badge.title = "\u7531 MCP open_ephemeral_tunnel \u5EFA\u7ACB\uFF0C\u8FDB\u7A0B\u9000\u51FA\u65F6\u81EA\u52A8\u5173\u95ED\uFF0C\u4E0D\u5199\u5165\u6301\u4E45\u5316\u89C4\u5219";
          mainLine.appendChild(badge);
        }
        if (r.active) {
          const conns = document.createElement("span");
          conns.className = "tunnel-conn-count";
          conns.textContent = `${r.connections ?? 0} \u4E2A\u8FDE\u63A5`;
          mainLine.appendChild(conns);
        }
        infoWrap.appendChild(mainLine);
        if (r.error) {
          const errLine = document.createElement("div");
          errLine.className = "tunnel-error-line";
          errLine.textContent = `\u5F02\u5E38\uFF1A${r.error}`;
          infoWrap.appendChild(errLine);
        }
        const ops = document.createElement("div");
        ops.style.display = "flex";
        ops.style.gap = "6px";
        const toggle = document.createElement("button");
        toggle.type = "button";
        toggle.textContent = r.active ? "\u505C\u6B62" : "\u542F\u52A8";
        toggle.addEventListener("click", async () => {
          try {
            if (r.active) await webApi.stopTunnel(r.id);
            else await webApi.startTunnel(r.id);
            await this.renderTunnels();
          } catch (err) {
            this.deps.toast(err instanceof Error ? err.message : "\u96A7\u9053\u64CD\u4F5C\u5931\u8D25", "error");
          }
        });
        ops.append(toggle);
        if (!r.ephemeral) {
          const del = document.createElement("button");
          del.type = "button";
          del.textContent = "\u5220\u9664";
          del.addEventListener("click", async () => {
            const ok = await this.deps.confirm(
              `\u5220\u9664\u96A7\u9053\u300C${r.name}\u300D\uFF1F`,
              r.active ? "\u8FD9\u6761\u8F6C\u53D1\u8FD8\u5728\u8FD0\u884C\uFF0C\u5220\u9664\u540E\u4F1A\u505C\u6389\u3002" : "\u8FD9\u6761\u8F6C\u53D1\u89C4\u5219\u4F1A\u4ECE\u672C\u673A\u79FB\u9664\u3002"
            );
            if (!ok) return;
            try {
              await webApi.deleteTunnel(r.id);
              await this.renderTunnels();
            } catch (err) {
              this.deps.toast(err instanceof Error ? err.message : "\u5220\u9664\u96A7\u9053\u5931\u8D25", "error");
            }
          });
          ops.append(del);
        }
        row.append(infoWrap, ops);
        rowsEl.appendChild(row);
      }
    }
    bindDialogs() {
      const snipDlg = document.getElementById("snippet-dialog");
      const snipName = document.getElementById("snip-name");
      const snipCat = document.getElementById("snip-cat");
      const snipCmd = document.getElementById("snip-cmd");
      const catCombo = document.getElementById("snip-cat-combobox");
      const catMenu = document.getElementById("snip-cat-menu");
      const catList = document.getElementById("snip-cat-list");
      const catClear = document.getElementById("clear-snip-cat");
      const catToggle = document.getElementById("toggle-snip-cat");
      let catMenuOpen = false;
      let catQueryActive = false;
      let catActiveIdx = -1;
      let catVisible = [];
      const syncCatClear = () => {
        if (!snipCat || !catClear) return;
        catClear.classList.toggle("hidden", snipCat.value.length === 0);
      };
      const getCatPool = () => this.deps.getSnippetCategories?.() ?? ["\u5E38\u7528"];
      const renderCatMenu = (scrollToSelected = false) => {
        if (!catList || !snipCat) return;
        const pool = getCatPool();
        const q = catQueryActive ? snipCat.value.trim().toLowerCase() : "";
        catVisible = q ? pool.filter((c) => c.toLowerCase().includes(q)) : pool;
        const exactExists = pool.some((c) => c.toLowerCase() === snipCat.value.trim().toLowerCase());
        if (catVisible.length === 0) {
          catActiveIdx = -1;
          const empty = document.createElement("div");
          empty.className = "font-combo-empty";
          empty.textContent = snipCat.value.trim() ? `\u4FDD\u5B58\u65F6\u5C06\u65B0\u5EFA\u5206\u7C7B\u300C${snipCat.value.trim()}\u300D` : "\u6682\u65E0\u5DF2\u6709\u5206\u7C7B\uFF0C\u53EF\u76F4\u63A5\u8F93\u5165\u521B\u5EFA";
          catList.replaceChildren(empty);
          return;
        }
        const curLower = snipCat.value.trim().toLowerCase();
        if (scrollToSelected) {
          catActiveIdx = catVisible.findIndex((c) => c.toLowerCase() === curLower);
        } else if (catActiveIdx >= catVisible.length) {
          catActiveIdx = catVisible.length - 1;
        }
        const nodes = catVisible.map((cat, idx) => {
          const btn = document.createElement("button");
          btn.type = "button";
          btn.className = "font-combo-item";
          btn.setAttribute("role", "option");
          const selected = cat.toLowerCase() === curLower;
          if (selected) btn.classList.add("selected");
          if (idx === catActiveIdx) btn.classList.add("active");
          btn.setAttribute("aria-selected", selected ? "true" : "false");
          btn.dataset.index = String(idx);
          const nameSpan = document.createElement("span");
          nameSpan.className = "font-combo-name";
          nameSpan.textContent = cat;
          btn.appendChild(nameSpan);
          if (selected) {
            const check = document.createElement("span");
            check.className = "font-combo-check";
            check.textContent = "\u2713";
            btn.appendChild(check);
          }
          return btn;
        });
        if (catQueryActive && snipCat.value.trim() && !exactExists) {
          const tip = document.createElement("div");
          tip.className = "font-combo-empty";
          tip.textContent = `\u4FDD\u5B58\u65F6\u5C06\u65B0\u5EFA\u5206\u7C7B\u300C${snipCat.value.trim()}\u300D`;
          catList.replaceChildren(...nodes, tip);
        } else {
          catList.replaceChildren(...nodes);
        }
        if (scrollToSelected && catActiveIdx >= 0) {
          nodes[catActiveIdx]?.scrollIntoView({ block: "nearest" });
        }
      };
      const openCatMenu = (scrollToSelected = true) => {
        if (!catMenu || !snipCat) return;
        catMenuOpen = true;
        catMenu.classList.remove("hidden");
        snipCat.setAttribute("aria-expanded", "true");
        renderCatMenu(scrollToSelected);
      };
      const closeCatMenu = () => {
        catMenuOpen = false;
        catQueryActive = false;
        catActiveIdx = -1;
        catMenu?.classList.add("hidden");
        snipCat?.setAttribute("aria-expanded", "false");
      };
      const chooseCat = (cat) => {
        if (!snipCat) return;
        snipCat.value = cat;
        syncCatClear();
        closeCatMenu();
        snipCat.focus();
      };
      const updateCatActive = (nextIdx, scroll = true) => {
        if (!catList || catVisible.length === 0) return;
        const wrapped = (nextIdx % catVisible.length + catVisible.length) % catVisible.length;
        catActiveIdx = wrapped;
        const items = catList.querySelectorAll(".font-combo-item");
        items.forEach((el, idx) => {
          const active = idx === wrapped;
          el.classList.toggle("active", active);
          if (active && scroll) el.scrollIntoView({ block: "nearest" });
        });
      };
      document.getElementById("history-refresh")?.addEventListener("click", () => void this.refreshHistory());
      document.getElementById("history-filter")?.addEventListener("input", (event) => {
        this.historyQuery = event.target.value;
        void this.refreshHistory();
      });
      document.getElementById("add-snippet")?.addEventListener("click", () => {
        if (snipName) snipName.value = "";
        if (snipCmd) snipCmd.value = "";
        const activeCat = this.deps.getActiveSnippetCategory?.();
        if (snipCat) snipCat.value = activeCat || "\u5E38\u7528";
        closeCatMenu();
        syncCatClear();
        snipDlg.showModal();
      });
      document.getElementById("cancel-snippet")?.addEventListener("click", () => snipDlg.close());
      snipDlg.addEventListener("cancel", (e) => {
        if (catMenuOpen) {
          e.preventDefault();
          closeCatMenu();
        }
      });
      snipDlg.addEventListener("close", () => closeCatMenu());
      snipDlg.addEventListener("mousedown", (e) => {
        if (catMenuOpen && catCombo && !catCombo.contains(e.target)) {
          closeCatMenu();
        }
      });
      snipCat?.addEventListener("click", () => {
        if (!catMenuOpen) {
          catQueryActive = false;
          openCatMenu(true);
        }
      });
      snipCat?.addEventListener("input", () => {
        catQueryActive = true;
        syncCatClear();
        if (!catMenuOpen) openCatMenu(false);
        else {
          catActiveIdx = -1;
          renderCatMenu(false);
        }
      });
      snipCat?.addEventListener("keydown", (e) => {
        if (e.key === "ArrowDown") {
          e.preventDefault();
          if (!catMenuOpen) {
            catQueryActive = false;
            openCatMenu(true);
          } else {
            updateCatActive(catActiveIdx + 1);
          }
          return;
        }
        if (e.key === "ArrowUp") {
          e.preventDefault();
          if (!catMenuOpen) {
            catQueryActive = false;
            openCatMenu(true);
          } else {
            updateCatActive(catActiveIdx < 0 ? catVisible.length - 1 : catActiveIdx - 1);
          }
          return;
        }
        if (e.key === "Enter" && catMenuOpen && catActiveIdx >= 0 && catVisible[catActiveIdx]) {
          e.preventDefault();
          chooseCat(catVisible[catActiveIdx]);
          return;
        }
        if (e.key === "Escape" && catMenuOpen) {
          e.preventDefault();
          e.stopPropagation();
          closeCatMenu();
        }
      });
      catToggle?.addEventListener("mousedown", (e) => e.preventDefault());
      catToggle?.addEventListener("click", () => {
        if (catMenuOpen) closeCatMenu();
        else {
          catQueryActive = false;
          openCatMenu(true);
          snipCat?.focus();
        }
      });
      catClear?.addEventListener("mousedown", (e) => e.preventDefault());
      catClear?.addEventListener("click", () => {
        if (!snipCat) return;
        snipCat.value = "";
        catQueryActive = false;
        syncCatClear();
        openCatMenu(false);
        snipCat.focus();
      });
      catList?.addEventListener("mousedown", (e) => {
        if (e.target?.closest(".font-combo-item")) e.preventDefault();
      });
      catList?.addEventListener("mousemove", (e) => {
        const item = e.target?.closest(".font-combo-item");
        if (!item) return;
        const idx = Number(item.dataset.index);
        if (Number.isInteger(idx) && idx !== catActiveIdx && catVisible[idx]) {
          updateCatActive(idx, false);
        }
      });
      catList?.addEventListener("click", (e) => {
        const item = e.target?.closest(".font-combo-item");
        if (!item) return;
        const idx = Number(item.dataset.index);
        const chosen = catVisible[idx];
        if (chosen) chooseCat(chosen);
      });
      document.getElementById("snippet-form")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
          await webApi.saveSnippet({
            name: snipName ? snipName.value : "",
            category: snipCat ? snipCat.value.trim() || "\u5E38\u7528" : "\u5E38\u7528",
            command: snipCmd ? snipCmd.value : ""
          });
          snipDlg.close();
          this.deps.reloadQuickOps?.();
        } catch (err) {
          this.deps.toast(err instanceof Error ? err.message : "\u5FEB\u6377\u547D\u4EE4\u6CA1\u6709\u4FDD\u5B58", "error");
        }
      });
      const tunDlg = document.getElementById("tunnel-dialog");
      const tunMode = document.getElementById("tun-mode");
      const syncMode = () => {
        const isSocks = tunMode.value === "socks5";
        document.getElementById("tun-rhost-wrap")?.classList.toggle("hidden", isSocks);
        document.getElementById("tun-rport-wrap")?.classList.toggle("hidden", isSocks);
      };
      tunMode.addEventListener("change", syncMode);
      document.getElementById("close-tunnels")?.addEventListener("click", () => tunDlg.close());
      document.getElementById("tunnel-form")?.addEventListener("submit", async (e) => {
        e.preventDefault();
        try {
          await webApi.saveTunnel({
            name: document.getElementById("tun-name").value,
            hostId: document.getElementById("tun-host").value,
            mode: tunMode.value,
            localHost: "127.0.0.1",
            localPort: Number(document.getElementById("tun-lport").value),
            remoteHost: document.getElementById("tun-rhost").value,
            remotePort: Number(document.getElementById("tun-rport").value)
          });
          await this.renderTunnels();
        } catch (err) {
          this.deps.toast(err instanceof Error ? err.message : "\u96A7\u9053\u89C4\u5219\u6CA1\u6709\u4FDD\u5B58", "error");
        }
      });
    }
  };
  function formatHistoryTime(iso) {
    try {
      const d = new Date(iso);
      if (isNaN(d.getTime())) return iso.slice(5, 16).replace("T", " ");
      const m = String(d.getMonth() + 1).padStart(2, "0");
      const day = String(d.getDate()).padStart(2, "0");
      const h = String(d.getHours()).padStart(2, "0");
      const min = String(d.getMinutes()).padStart(2, "0");
      return `${m}-${day} ${h}:${min}`;
    } catch {
      return iso.slice(5, 16).replace("T", " ");
    }
  }

  // src/renderer/update-logic.ts
  function shouldAutoShowUpdateDialog(state, dismissedInSession) {
    if (!state.hasUpdate || state.ignored || !state.latestVersion) return false;
    if (state.latestVersion === dismissedInSession) return false;
    return state.phase === "available";
  }
  function formatVersionTag(ver) {
    const clean = (ver || "").trim().replace(/^[vV]+/, "");
    return clean ? `v${clean}` : "\u2014";
  }
  function formatReleaseDate(iso) {
    if (!iso) return "";
    const match = /^(\d{4}-\d{2}-\d{2})/.exec(iso.trim());
    return match ? match[1] : "";
  }
  function computeUpdatePercent(downloaded, total) {
    if (!Number.isFinite(total) || total <= 0) return null;
    const pct = Math.round(Math.max(0, downloaded) / total * 100);
    return Math.max(0, Math.min(100, pct));
  }
  function parseInlineSegments(line) {
    const out = [];
    const tokenRe = /(`[^`\n]+`|\*\*[^*\n]+\*\*)/g;
    let last = 0;
    let m;
    while ((m = tokenRe.exec(line)) !== null) {
      if (m.index > last) {
        out.push({ kind: "text", text: line.slice(last, m.index) });
      }
      const token = m[0];
      if (token.startsWith("`") && token.endsWith("`")) {
        out.push({ kind: "code", text: token.slice(1, -1) });
      } else if (token.startsWith("**") && token.endsWith("**")) {
        out.push({ kind: "bold", text: token.slice(2, -2) });
      }
      last = m.index + token.length;
    }
    if (last < line.length) {
      out.push({ kind: "text", text: line.slice(last) });
    }
    return out.length ? out : [{ kind: "text", text: line }];
  }
  function parseReleaseNotesBlocks(markdown) {
    const text = (markdown || "").replace(/\r\n/g, "\n").trim();
    if (!text) return [];
    const blocks = [];
    for (const rawLine of text.split("\n")) {
      const line = rawLine.trim();
      if (!line) continue;
      const heading = /^(#{1,4})\s+(.+)$/.exec(line);
      if (heading) {
        blocks.push({ kind: "heading", level: heading[1].length, text: heading[2].trim() });
        continue;
      }
      const bullet = /^[-*•]\s+(.+)$/.exec(line);
      if (bullet) {
        blocks.push({ kind: "list-item", segments: parseInlineSegments(bullet[1].trim()) });
        continue;
      }
      blocks.push({ kind: "paragraph", segments: parseInlineSegments(line) });
    }
    return blocks;
  }

  // src/renderer/update-dialog.ts
  var STARTUP_CHECK_DELAY_MS = 2500;
  var UpdateDialogController = class {
    deps;
    state = null;
    dismissedVersion = null;
    manualChecking = false;
    startupTimer = null;
    dialog;
    titleEl;
    dateEl;
    curVerEl;
    newVerEl;
    sizeEl;
    releaseNameEl;
    notesEl;
    progressBox;
    progressLabel;
    progressMeta;
    progressFill;
    errorBox;
    errorText;
    manualLink;
    closeBtn;
    ignoreBtn;
    actionBtn;
    moreDot;
    menuDot;
    menuLabel;
    constructor(deps) {
      this.deps = deps;
      this.dialog = document.getElementById("update-dialog");
      this.titleEl = document.getElementById("update-dialog-title");
      this.dateEl = document.getElementById("update-date");
      this.curVerEl = document.getElementById("update-cur-ver");
      this.newVerEl = document.getElementById("update-new-ver");
      this.sizeEl = document.getElementById("update-asset-size");
      this.releaseNameEl = document.getElementById("update-release-name");
      this.notesEl = document.getElementById("update-notes");
      this.progressBox = document.getElementById("update-progress-box");
      this.progressLabel = document.getElementById("update-progress-label");
      this.progressMeta = document.getElementById("update-progress-meta");
      this.progressFill = document.getElementById("update-progress-fill");
      this.errorBox = document.getElementById("update-error-box");
      this.errorText = document.getElementById("update-error-text");
      this.manualLink = document.getElementById("update-manual-link");
      this.closeBtn = document.getElementById("update-close-btn");
      this.ignoreBtn = document.getElementById("update-ignore-btn");
      this.actionBtn = document.getElementById("update-action-btn");
      this.moreDot = document.getElementById("nav-more-dot");
      this.menuDot = document.getElementById("nav-update-dot");
      this.menuLabel = document.getElementById("check-update-label");
      this.bindEvents();
    }
    bindEvents() {
      this.closeBtn?.addEventListener("click", () => this.dismissForSession());
      this.dialog?.addEventListener("cancel", (event) => {
        event.preventDefault();
        this.dismissForSession();
      });
      this.ignoreBtn?.addEventListener("click", () => void this.handleIgnore());
      this.actionBtn?.addEventListener("click", () => void this.handlePrimaryAction());
    }
    /** 启动后延迟后台静默检查更新，不阻塞终端首屏渲染。 */
    scheduleStartupCheck() {
      void webApi.getUpdateStatus().then((snap) => {
        this.applyState(snap, false);
      }).catch(() => {
      });
      if (this.startupTimer !== null) window.clearTimeout(this.startupTimer);
      this.startupTimer = window.setTimeout(() => {
        this.startupTimer = null;
        void this.runCheck(false);
      }, STARTUP_CHECK_DELAY_MS);
    }
    /** 用户手动点击「检查更新」时触发，无论该版本是否被忽略都会展示更新弹窗或结果提示。 */
    async checkManually() {
      if (this.manualChecking) return;
      this.manualChecking = true;
      try {
        await this.runCheck(true);
      } finally {
        this.manualChecking = false;
      }
    }
    /** 接收后端 WebSocket 推送的实时下载进度与安装阶段状态。 */
    onUpdateEvent(next) {
      this.applyState(next, false);
    }
    async runCheck(manual) {
      if (manual) this.deps.toast("\u6B63\u5728\u68C0\u67E5\u65B0\u7248\u672C\u2026");
      try {
        const snap = await webApi.checkUpdate();
        this.applyState(snap, manual);
        if (manual) {
          if (snap.hasUpdate) {
            this.openDialog();
          } else {
            this.deps.toast(`\u5F53\u524D\u5DF2\u662F\u6700\u65B0\u7248\u672C (${formatVersionTag(snap.currentVersion)})`);
          }
        } else if (shouldAutoShowUpdateDialog(snap, this.dismissedVersion)) {
          this.openDialog();
        }
      } catch (err) {
        if (manual) {
          this.deps.toast(err instanceof Error ? err.message : "\u68C0\u67E5\u66F4\u65B0\u5931\u8D25\uFF0C\u8BF7\u68C0\u67E5\u7F51\u7EDC\u8FDE\u63A5", "error");
        }
      }
    }
    applyState(next, forceRender) {
      this.state = next;
      const showDot = Boolean(next.hasUpdate);
      this.moreDot?.classList.toggle("hidden", !showDot);
      this.menuDot?.classList.toggle("hidden", !showDot);
      if (this.menuLabel) {
        const curTag = formatVersionTag(next.currentVersion);
        this.menuLabel.textContent = next.hasUpdate && next.latestVersion ? `\u53D1\u73B0\u65B0\u7248\u672C ${formatVersionTag(next.latestVersion)}` : `\u68C0\u67E5\u66F4\u65B0 (${curTag})`;
      }
      if (this.dialog?.open || forceRender) {
        this.renderDialog(next);
      }
    }
    openDialog() {
      if (!this.dialog || !this.state) return;
      this.renderDialog(this.state);
      if (!this.dialog.open) this.dialog.showModal();
    }
    dismissForSession() {
      const phase = this.state?.phase;
      if (phase === "verifying" || phase === "installing") return;
      if (phase === "downloading") {
        this.deps.toast("\u5B89\u88C5\u5305\u6B63\u5728\u4E0B\u8F7D\u4E2D\uFF0C\u5982\u9700\u9000\u51FA\u8BF7\u5148\u70B9\u51FB\u300C\u53D6\u6D88\u4E0B\u8F7D\u300D");
        return;
      }
      if (this.state?.latestVersion) {
        this.dismissedVersion = this.state.latestVersion;
      }
      if (this.dialog?.open) this.dialog.close();
    }
    async handleIgnore() {
      const ver = this.state?.latestVersion;
      if (!ver) {
        if (this.dialog?.open) this.dialog.close();
        return;
      }
      if (this.ignoreBtn) this.ignoreBtn.disabled = true;
      try {
        const snap = await webApi.ignoreUpdate(ver);
        this.state = snap;
        this.dismissedVersion = ver;
        if (this.dialog?.open) this.dialog.close();
        this.deps.toast(`\u5DF2\u5FFD\u7565 ${formatVersionTag(ver)}\uFF0C\u5C06\u7EE7\u7EED\u4F7F\u7528\u5F53\u524D\u7248\u672C`);
      } catch (err) {
        this.deps.toast(err instanceof Error ? err.message : "\u4FDD\u5B58\u5FFD\u7565\u72B6\u6001\u5931\u8D25", "error");
      } finally {
        if (this.ignoreBtn) this.ignoreBtn.disabled = false;
      }
    }
    async handlePrimaryAction() {
      if (!this.state) return;
      if (this.state.phase === "downloading") {
        try {
          await webApi.cancelUpdate();
          this.deps.toast("\u5DF2\u53D6\u6D88\u5B89\u88C5\u5305\u4E0B\u8F7D");
        } catch (err) {
          this.deps.toast(err instanceof Error ? err.message : "\u53D6\u6D88\u4E0B\u8F7D\u5931\u8D25", "error");
        }
        return;
      }
      if (!this.state.canAutoInstall) {
        if (this.state.htmlUrl) window.open(this.state.htmlUrl, "_blank", "noopener,noreferrer");
        return;
      }
      if (this.actionBtn) this.actionBtn.disabled = true;
      try {
        const snap = await webApi.installUpdate();
        this.applyState(snap, true);
      } catch (err) {
        this.deps.toast(err instanceof Error ? err.message : "\u542F\u52A8\u81EA\u52A8\u66F4\u65B0\u5931\u8D25", "error");
        if (this.state) this.renderDialog(this.state);
      }
    }
    renderDialog(s) {
      if (this.titleEl) {
        this.titleEl.textContent = s.phase === "installing" ? "\u6B63\u5728\u5B89\u88C5\u66F4\u65B0" : s.phase === "downloading" || s.phase === "verifying" ? "\u6B63\u5728\u4E0B\u8F7D\u65B0\u7248\u672C" : "\u53D1\u73B0\u65B0\u7248\u672C";
      }
      if (this.curVerEl) this.curVerEl.textContent = formatVersionTag(s.currentVersion);
      if (this.newVerEl) this.newVerEl.textContent = formatVersionTag(s.latestVersion);
      const dateStr = formatReleaseDate(s.publishedAt);
      if (this.dateEl) {
        this.dateEl.textContent = dateStr ? `\u53D1\u5E03\u4E8E ${dateStr}` : "";
        this.dateEl.classList.toggle("hidden", !dateStr);
      }
      if (this.sizeEl) {
        const hasSize = s.assetSize > 0;
        this.sizeEl.textContent = hasSize ? formatBytes(s.assetSize) : "";
        this.sizeEl.classList.toggle("hidden", !hasSize);
      }
      if (this.releaseNameEl) {
        const title = (s.releaseName || "").trim();
        this.releaseNameEl.textContent = title;
        this.releaseNameEl.classList.toggle("hidden", !title);
      }
      this.renderNotes(s.notes);
      this.renderProgressAndButtons(s);
      if (this.manualLink) {
        const url = (s.htmlUrl || "").trim();
        const safe = url.startsWith("https://github.com/zhangqi77ok-sys/tianshell/releases");
        this.manualLink.classList.toggle("hidden", !safe);
        if (safe) this.manualLink.href = url;
      }
    }
    renderNotes(markdown) {
      if (!this.notesEl) return;
      this.notesEl.textContent = "";
      const blocks = parseReleaseNotesBlocks(markdown);
      if (!blocks.length) {
        const empty = document.createElement("p");
        empty.className = "update-notes-empty";
        empty.textContent = "\u8BE5\u7248\u672C\u672A\u586B\u5199\u8BE6\u7EC6\u66F4\u65B0\u8BF4\u660E\uFF0C\u53EF\u76F4\u63A5\u70B9\u51FB\u300C\u7ACB\u5373\u66F4\u65B0\u300D\u4F53\u9A8C\u6700\u65B0\u529F\u80FD\u4E0E\u4FEE\u590D\u3002";
        this.notesEl.appendChild(empty);
        return;
      }
      let activeList = null;
      for (const block of blocks) {
        if (block.kind === "list-item") {
          if (!activeList) {
            activeList = document.createElement("ul");
            activeList.className = "update-notes-list";
            this.notesEl.appendChild(activeList);
          }
          const li = document.createElement("li");
          appendInlineSegments(li, block.segments);
          activeList.appendChild(li);
          continue;
        }
        activeList = null;
        if (block.kind === "heading") {
          const h = document.createElement("div");
          h.className = `update-notes-h level-${Math.min(3, block.level)}`;
          h.textContent = block.text;
          this.notesEl.appendChild(h);
        } else {
          const p = document.createElement("p");
          p.className = "update-notes-p";
          appendInlineSegments(p, block.segments);
          this.notesEl.appendChild(p);
        }
      }
    }
    renderProgressAndButtons(s) {
      const busy = s.phase === "downloading" || s.phase === "verifying" || s.phase === "installing";
      this.progressBox?.classList.toggle("hidden", !busy);
      if (busy) {
        const pct = computeUpdatePercent(s.downloaded, s.assetSize);
        if (this.progressLabel) {
          this.progressLabel.textContent = s.phase === "verifying" ? "\u6B63\u5728\u6821\u9A8C\u5B89\u88C5\u5305\u5B8C\u6574\u6027 (SHA-256)\u2026" : s.phase === "installing" ? "\u6821\u9A8C\u901A\u8FC7\uFF0C\u6B63\u5728\u542F\u52A8\u9759\u9ED8\u8986\u76D6\u5B89\u88C5\u5E76\u81EA\u52A8\u91CD\u542F\u2026" : `\u6B63\u5728\u4E0B\u8F7D ${s.assetName || "\u5B89\u88C5\u5305"}\u2026`;
        }
        if (this.progressMeta) {
          if (s.phase === "downloading") {
            const parts = [];
            if (pct !== null) parts.push(`${pct}%`);
            parts.push(s.assetSize > 0 ? `${formatBytes(s.downloaded)} / ${formatBytes(s.assetSize)}` : formatBytes(s.downloaded));
            if (s.speedBps > 0) parts.push(formatSpeed(s.speedBps));
            this.progressMeta.textContent = parts.join(" \xB7 ");
          } else {
            this.progressMeta.textContent = s.phase === "installing" ? "\u5373\u5C06\u91CD\u542F" : "\u6821\u9A8C\u4E2D";
          }
        }
        if (this.progressFill) {
          const indeterminate = s.phase !== "downloading" || pct === null;
          this.progressFill.classList.toggle("indeterminate", indeterminate);
          this.progressFill.style.width = indeterminate ? "100%" : `${pct}%`;
        }
      }
      const hasErr = s.phase === "error" && Boolean(s.error);
      this.errorBox?.classList.toggle("hidden", !hasErr);
      if (this.errorText) this.errorText.textContent = hasErr ? s.error || "" : "";
      if (this.closeBtn) this.closeBtn.disabled = s.phase === "verifying" || s.phase === "installing";
      if (this.ignoreBtn) {
        this.ignoreBtn.disabled = busy;
        this.ignoreBtn.classList.toggle("hidden", s.phase === "installing");
      }
      if (this.actionBtn) {
        this.actionBtn.classList.remove("primary", "danger");
        if (s.phase === "downloading") {
          this.actionBtn.disabled = false;
          this.actionBtn.classList.add("danger");
          this.actionBtn.textContent = "\u53D6\u6D88\u4E0B\u8F7D";
        } else if (s.phase === "verifying") {
          this.actionBtn.disabled = true;
          this.actionBtn.classList.add("primary");
          this.actionBtn.textContent = "\u6821\u9A8C\u4E2D\u2026";
        } else if (s.phase === "installing") {
          this.actionBtn.disabled = true;
          this.actionBtn.classList.add("primary");
          this.actionBtn.textContent = "\u6B63\u5728\u5B89\u88C5\u5E76\u91CD\u542F\u2026";
        } else if (!s.canAutoInstall) {
          this.actionBtn.disabled = false;
          this.actionBtn.classList.add("primary");
          this.actionBtn.textContent = "\u524D\u5F80\u4E0B\u8F7D\u9875";
        } else if (s.phase === "error") {
          this.actionBtn.disabled = false;
          this.actionBtn.classList.add("primary");
          this.actionBtn.textContent = "\u91CD\u8BD5\u66F4\u65B0";
        } else {
          this.actionBtn.disabled = false;
          this.actionBtn.classList.add("primary");
          this.actionBtn.textContent = "\u7ACB\u5373\u66F4\u65B0";
        }
      }
    }
  };
  function appendInlineSegments(parent, segments) {
    for (const seg of segments) {
      if (seg.kind === "bold") {
        const strong = document.createElement("strong");
        strong.textContent = seg.text;
        parent.appendChild(strong);
      } else if (seg.kind === "code") {
        const code = document.createElement("code");
        code.textContent = seg.text;
        parent.appendChild(code);
      } else {
        parent.appendChild(document.createTextNode(seg.text));
      }
    }
  }

  // src/renderer/renderer.ts
  var TERM_THEME = {
    background: "#0c0c0c",
    foreground: "#cccccc",
    cursor: "#f2f2f2",
    cursorAccent: "#0c0c0c",
    selectionBackground: "#264f78",
    black: "#0c0c0c",
    red: "#c50f1f",
    green: "#13a10e",
    yellow: "#c19c00",
    blue: "#3b78ff",
    magenta: "#bc3fbc",
    cyan: "#11a8cd",
    white: "#cccccc",
    brightBlack: "#767676",
    brightRed: "#e74856",
    brightGreen: "#16c60c",
    brightYellow: "#f9f1a5",
    brightBlue: "#3b78ff",
    brightMagenta: "#b4009e",
    brightCyan: "#61d6d6",
    brightWhite: "#f2f2f2"
  };
  var TERM_THEME_LIGHT = {
    background: "#f6f3ec",
    foreground: "#1c1915",
    cursor: "#1c1915",
    cursorAccent: "#f6f3ec",
    selectionBackground: "#c9daf8",
    black: "#1c1915",
    red: "#c2410c",
    green: "#3f6212",
    yellow: "#a16207",
    blue: "#1d4ed8",
    magenta: "#7e22ce",
    cyan: "#0f766e",
    white: "#44403c",
    brightBlack: "#78716c",
    brightRed: "#dc2626",
    brightGreen: "#15803d",
    brightYellow: "#ca8a04",
    brightBlue: "#2563eb",
    brightMagenta: "#a21caf",
    brightCyan: "#0e7490",
    brightWhite: "#1c1915"
  };
  function termTheme() {
    return document.documentElement.getAttribute("data-theme") === "light" ? TERM_THEME_LIGHT : TERM_THEME;
  }
  function applyTermTheme() {
    const theme = termTheme();
    for (const tab of tabs.values()) tab.term.options.theme = theme;
  }
  function syncThemeToggle() {
    const btn = document.getElementById("theme-toggle");
    if (!btn) return;
    const light = document.documentElement.getAttribute("data-theme") === "light";
    btn.textContent = light ? "\u4EAE\u8272" : "\u6697\u8272";
    btn.title = light ? "\u5F53\u524D\u662F\u4EAE\u8272\uFF0C\u70B9\u51FB\u6539\u6210\u6697\u8272" : "\u5F53\u524D\u662F\u6697\u8272\uFF0C\u70B9\u51FB\u6539\u6210\u4EAE\u8272";
  }
  var currentView = "terminal";
  var currentSplitMode = "single";
  var secondaryId = null;
  var activeId = null;
  var fontSize = 14;
  var fontFamily = "";
  function currentTermFont() {
    return resolveTermFont(fontFamily);
  }
  function syncFontPreview(overrideFamily) {
    const preview = document.getElementById("set-font-preview");
    if (!preview) return;
    const rawFamily = overrideFamily ?? (document.getElementById("set-font-family")?.value ?? fontFamily);
    const rawSize = Number(document.getElementById("set-font")?.value ?? fontSize);
    const size = Number.isFinite(rawSize) && rawSize >= 11 && rawSize <= 22 ? rawSize : fontSize;
    preview.style.fontFamily = resolveTermFont(rawFamily);
    preview.style.fontSize = `${size}px`;
  }
  function syncFontClearBtn() {
    const input = document.getElementById("set-font-family");
    const clearBtn = document.getElementById("clear-font-family");
    if (!input || !clearBtn) return;
    clearBtn.classList.toggle("hidden", input.value.length === 0);
  }
  var fontsLoadSeq = 0;
  var systemFontsAll = [];
  var systemFontsMono = /* @__PURE__ */ new Set();
  var fontFilterMode = "all";
  var fontQueryActive = false;
  var fontMenuOpen = false;
  var fontActiveIndex = -1;
  var fontVisibleItems = [];
  function currentFontBaseList() {
    if (fontFilterMode === "mono") {
      return systemFontsAll.filter((name) => systemFontsMono.has(name.toLowerCase()));
    }
    return systemFontsAll;
  }
  function currentSelectedFontTokens() {
    const raw = document.getElementById("set-font-family")?.value ?? "";
    return new Set(
      raw.split(",").map((s) => s.replace(/["']/g, "").trim().toLowerCase()).filter(Boolean)
    );
  }
  function renderFontComboList(scrollToSelected = false) {
    const listEl = document.getElementById("font-combo-list");
    const countEl = document.getElementById("font-combo-count");
    const input = document.getElementById("set-font-family");
    if (!listEl || !input) return;
    const base = currentFontBaseList();
    fontVisibleItems = filterFontOptions(base, input.value, fontQueryActive);
    if (countEl) {
      countEl.textContent = fontQueryActive ? `${fontVisibleItems.length} / ${base.length}` : `${base.length} \u6B3E`;
    }
    if (fontVisibleItems.length === 0) {
      fontActiveIndex = -1;
      const empty = document.createElement("div");
      empty.className = "font-combo-empty";
      empty.textContent = systemFontsAll.length === 0 ? "\u672A\u8BFB\u53D6\u5230\u7CFB\u7EDF\u5B57\u4F53\uFF0C\u53EF\u76F4\u63A5\u5728\u4E0A\u65B9\u8F93\u5165\u5B57\u4F53\u540D" : "\u6CA1\u6709\u5339\u914D\u7684\u5B57\u4F53\uFF0C\u53EF\u6E05\u7A7A\u540E\u91CD\u9009\u6216\u76F4\u63A5\u8F93\u5165\u5B57\u4F53\u6808";
      listEl.replaceChildren(empty);
      return;
    }
    const selectedTokens = currentSelectedFontTokens();
    if (scrollToSelected) {
      const firstMatch = fontVisibleItems.findIndex((name) => selectedTokens.has(name.toLowerCase()));
      fontActiveIndex = firstMatch >= 0 ? firstMatch : -1;
    } else if (fontActiveIndex >= fontVisibleItems.length) {
      fontActiveIndex = fontVisibleItems.length - 1;
    }
    const nodes = fontVisibleItems.map((name, idx) => {
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = "font-combo-item";
      btn.setAttribute("role", "option");
      const isSelected = selectedTokens.has(name.toLowerCase());
      if (isSelected) btn.classList.add("selected");
      if (idx === fontActiveIndex) btn.classList.add("active");
      btn.setAttribute("aria-selected", isSelected ? "true" : "false");
      btn.dataset.index = String(idx);
      const nameSpan = document.createElement("span");
      nameSpan.className = "font-combo-name";
      nameSpan.textContent = name;
      nameSpan.style.fontFamily = resolveTermFont(name);
      btn.appendChild(nameSpan);
      const meta = document.createElement("span");
      meta.className = "font-combo-meta";
      if (systemFontsMono.has(name.toLowerCase()) && fontFilterMode === "all") {
        const badge = document.createElement("span");
        badge.className = "font-combo-badge";
        badge.textContent = "\u7B49\u5BBD";
        meta.appendChild(badge);
      }
      if (isSelected) {
        const check = document.createElement("span");
        check.className = "font-combo-check";
        check.textContent = "\u2713";
        meta.appendChild(check);
      }
      btn.appendChild(meta);
      return btn;
    });
    listEl.replaceChildren(...nodes);
    if (scrollToSelected && fontActiveIndex >= 0) {
      nodes[fontActiveIndex]?.scrollIntoView({ block: "nearest" });
    }
  }
  function updateFontComboActive(nextIndex, preview, scroll = true) {
    const listEl = document.getElementById("font-combo-list");
    if (!listEl || fontVisibleItems.length === 0) return;
    const wrapped = (nextIndex % fontVisibleItems.length + fontVisibleItems.length) % fontVisibleItems.length;
    fontActiveIndex = wrapped;
    const items = listEl.querySelectorAll(".font-combo-item");
    items.forEach((el, idx) => {
      const active = idx === wrapped;
      el.classList.toggle("active", active);
      if (active && scroll) el.scrollIntoView({ block: "nearest" });
    });
    if (preview) {
      syncFontPreview(fontVisibleItems[wrapped]);
    }
  }
  function openFontMenu(scrollToSelected = true) {
    const menu = document.getElementById("font-combo-menu");
    const input = document.getElementById("set-font-family");
    if (!menu || !input) return;
    fontMenuOpen = true;
    menu.classList.remove("hidden");
    input.setAttribute("aria-expanded", "true");
    renderFontComboList(scrollToSelected);
  }
  function closeFontMenu() {
    const menu = document.getElementById("font-combo-menu");
    const input = document.getElementById("set-font-family");
    fontMenuOpen = false;
    fontQueryActive = false;
    fontActiveIndex = -1;
    menu?.classList.add("hidden");
    input?.setAttribute("aria-expanded", "false");
    syncFontPreview();
  }
  function selectFontOption(name) {
    const input = document.getElementById("set-font-family");
    if (!input) return;
    input.value = applyFontChoice(input.value, name);
    syncFontClearBtn();
    closeFontMenu();
    input.focus();
  }
  async function loadSystemFonts() {
    const seq = ++fontsLoadSeq;
    const hintEl = document.getElementById("set-font-hint");
    try {
      const res = await webApi.listFonts();
      if (seq !== fontsLoadSeq) return;
      systemFontsAll = res.fonts;
      systemFontsMono = new Set((res.monoFonts ?? []).map((n) => n.toLowerCase()));
      if (hintEl) {
        hintEl.textContent = res.fonts.length > 0 ? `\u5DF2\u8BFB\u53D6\u672C\u673A ${res.fonts.length} \u6B3E\u5B57\u4F53\uFF08\u5176\u4E2D\u7B49\u5BBD ${systemFontsMono.size} \u6B3E\uFF09\uFF1B\u70B9\u51FB\u8F93\u5165\u6846\u53EF\u91CD\u9009\u5168\u90E8\u5B57\u4F53\uFF0C\u7559\u7A7A\u6062\u590D\u9ED8\u8BA4\u3002` : "\u672A\u80FD\u8BFB\u53D6\u7CFB\u7EDF\u5B57\u4F53\u5217\u8868\uFF0C\u4ECD\u53EF\u624B\u52A8\u8F93\u5165\u5DF2\u5B89\u88C5\u7684\u5B57\u4F53\u540D\uFF0C\u7559\u7A7A\u6062\u590D\u9ED8\u8BA4\u3002";
      }
      if (fontMenuOpen) {
        renderFontComboList(!fontQueryActive);
      }
    } catch {
      if (seq !== fontsLoadSeq) return;
      if (hintEl) {
        hintEl.textContent = "\u672A\u80FD\u8BFB\u53D6\u7CFB\u7EDF\u5B57\u4F53\u5217\u8868\uFF0C\u4ECD\u53EF\u624B\u52A8\u8F93\u5165\u5DF2\u5B89\u88C5\u7684\u5B57\u4F53\u540D\uFF0C\u7559\u7A7A\u6062\u590D\u9ED8\u8BA4\u3002";
      }
      if (fontMenuOpen) {
        renderFontComboList(false);
      }
    }
  }
  var tabs = /* @__PURE__ */ new Map();
  var pendingConnections = /* @__PURE__ */ new Map();
  var cancelledHostIds = /* @__PURE__ */ new Set();
  var hostErrors = /* @__PURE__ */ new Map();
  var broadcastChecked = /* @__PURE__ */ new Set();
  var selectedHostId = null;
  var toastEl = document.getElementById("toast");
  var toastTimer = 0;
  function markSelectedHost(hostId) {
    selectedHostId = hostId;
    if (hostId) treeCtrl.setSelection([hostId], hostId);
    else treeCtrl.setSelection([], null);
  }
  function showToast(msg, kind = "info") {
    window.clearTimeout(toastTimer);
    toastEl.textContent = msg;
    toastEl.classList.toggle("error", kind === "error");
    toastEl.classList.add("show");
    toastTimer = window.setTimeout(() => toastEl.classList.remove("show"), kind === "error" ? 4600 : 2200);
  }
  function confirmAction(title, body, okLabel = "\u5220\u9664") {
    const dlg = document.getElementById("confirm-dialog");
    const form = document.getElementById("confirm-form");
    const ok = document.getElementById("confirm-ok");
    document.getElementById("confirm-title").textContent = title;
    document.getElementById("confirm-body").textContent = body;
    ok.textContent = okLabel;
    return new Promise((resolve) => {
      const onCancel = () => finish(false);
      const finish = (value) => {
        dlg.removeEventListener("cancel", onCancel);
        dlg.close();
        form.onsubmit = null;
        resolve(value);
      };
      form.onsubmit = (event) => {
        event.preventDefault();
        finish(true);
      };
      document.getElementById("cancel-confirm").onclick = () => finish(false);
      dlg.addEventListener("cancel", onCancel);
      dlg.showModal();
    });
  }
  function promptText(title, defaultVal = "") {
    const dlg = document.getElementById("prompt-dialog");
    const input = document.getElementById("prompt-input");
    const form = document.getElementById("prompt-form");
    document.getElementById("prompt-title").textContent = title;
    input.value = defaultVal;
    return new Promise((resolve) => {
      let settled = false;
      const finish = (val) => {
        if (settled) return;
        settled = true;
        dlg.removeEventListener("cancel", onCancel);
        form.onsubmit = null;
        dlg.close();
        resolve(val);
      };
      const onCancel = (event) => {
        event.preventDefault();
        finish(null);
      };
      form.onsubmit = (event) => {
        event.preventDefault();
        finish(input.value.trim());
      };
      document.getElementById("cancel-prompt").onclick = () => finish(null);
      dlg.addEventListener("cancel", onCancel);
      dlg.showModal();
    });
  }
  var sftpCtrl = new SftpController({
    getActiveSshId: () => {
      const tab = activeId ? tabs.get(activeId) : null;
      return tab && !tab.closed && tab.info.kind === "ssh" ? tab.info.sessionId : null;
    },
    getActiveSessionInfo: () => {
      const tab = activeId ? tabs.get(activeId) : null;
      if (!tab) return null;
      return {
        sessionId: tab.info.sessionId,
        kind: tab.info.kind,
        alias: tab.info.alias,
        username: tab.info.username,
        host: tab.info.host,
        port: tab.info.port,
        closed: tab.closed
      };
    },
    onSyncTerminalPwd: (dir) => {
      if (!activeId) {
        showToast("\u8BF7\u5148\u6253\u5F00\u6216\u9009\u4E2D\u4E00\u4E2A\u7EC8\u7AEF\u4F1A\u8BDD", "error");
        return;
      }
      const tab = tabs.get(activeId);
      if (!tab || tab.closed) {
        showToast("\u5F53\u524D\u7EC8\u7AEF\u4F1A\u8BDD\u5DF2\u65AD\u5F00", "error");
        return;
      }
      const isPs = tab.info.shell === "powershell";
      const cmd = isPs ? `Set-Location -LiteralPath '${dir.replace(/'/g, "''")}'` : `cd '${dir.replace(/'/g, "'\\''")}'`;
      sendToActive(quickCommandInput(cmd, isPs ? "powershell" : "posix"));
      showToast(`\u5DF2\u5728\u7EC8\u7AEF\u5207\u6362\u76EE\u5F55: ${dir}`);
    },
    toast: showToast,
    promptText,
    confirm: confirmAction,
    onDirChange: () => updateSessionContext(),
    onDownloadDirUpdated: (downloadDir, effectiveDir) => {
      const dlInput = document.getElementById("set-download-dir");
      if (dlInput) {
        dlInput.value = downloadDir;
        dlInput.placeholder = effectiveDir || "\u9ED8\u8BA4\u4F7F\u7528\u7CFB\u7EDF\u4E0B\u8F7D\u76EE\u5F55 (Downloads)";
      }
    },
    onTransferPanelOpen: () => {
      document.getElementById("nav-ops-menu")?.classList.add("hidden");
      document.getElementById("nav-ops-toggle")?.setAttribute("aria-expanded", "false");
      const more = document.getElementById("nav-more");
      more?.parentElement?.classList.remove("open");
      more?.setAttribute("aria-expanded", "false");
    }
  });
  var treeCtrl = new HostTreeController({
    onOpenHost: (hostId) => void openSshTab(hostId, true, "reuse"),
    onOpenAnother: (hostId) => void openSshTab(hostId, true, "another"),
    onOpenHosts: (hostIds) => {
      hostIds.forEach((id, idx) => {
        void openSshTab(id, idx === 0, "reuse");
      });
    },
    onSelectionChange: (_hostIds, primaryId) => {
      selectedHostId = primaryId;
    },
    onCancelConnect: (hostId) => cancelConnect(hostId),
    toast: showToast,
    promptText,
    confirm: confirmAction,
    getActiveHostIds: () => new Set(Array.from(tabs.values()).filter((t) => !t.closed).map((t) => t.info.hostId).filter(Boolean)),
    getHostUi: (hostId) => {
      const pending = pendingConnections.get(hostId);
      return {
        connecting: Boolean(pending) && !pending?.cancelled,
        cancelling: Boolean(pending?.cancelled),
        error: hostErrors.get(hostId) ?? null,
        selected: selectedHostId === hostId
      };
    }
  });
  var updateCtrl = new UpdateDialogController({ toast: showToast });
  var monCtrl = new MonitorAndToolsController({
    onFillCommand: (cmd) => fillCommand(cmd),
    getHosts: () => treeCtrl.hosts,
    toast: showToast,
    confirm: confirmAction,
    reloadQuickOps: () => {
      void renderQuickOpsBar();
    },
    getSnippetCategories: () => mergeSnippetCategories(collectSnippetCategories(quickOpsAllItems)),
    getActiveSnippetCategory: () => activeQuickOpsCategory
  });
  function handleWsEvent(msg) {
    const type = String(msg.type || "");
    if (type === "term:data" && typeof msg.sessionId === "string" && typeof msg.data === "string") {
      const tab = tabs.get(msg.sessionId);
      if (tab && !tab.closed) void tab.output(decodeTerminalBytes(msg.data));
    } else if ((type === "term:closed" || type === "session:closed") && typeof msg.sessionId === "string") {
      markClosed(msg.sessionId);
    } else if (type === "session:opened" && msg.session && typeof msg.session === "object") {
      const info = msg.session;
      if (info.hostId && cancelledHostIds.has(info.hostId)) {
        cancelledHostIds.delete(info.hostId);
        pendingConnections.delete(info.hostId);
        void webApi.closeSession(info.sessionId);
        renderTabs();
        treeCtrl.render();
        if (tabs.size === 0) showIdleEmpty();
        return;
      }
      if (info.sessionId) createTermInstance(info, false);
    } else if (type === "metrics:update" && typeof msg.sessionId === "string") {
      const tab = tabs.get(msg.sessionId);
      if (!tab || tab.closed) return;
      tab.metrics = msg.metrics;
      if (acceptLiveMetrics(msg.sessionId, activeId, tab.closed)) showMetricsFor(tab);
    } else if (type === "catalog:changed") {
      void refreshLive(String(msg.kind || "disk"));
    } else if (type === "transfer:progress") {
      sftpCtrl.onTransferProgress(msg.task);
    } else if (type === "update:state" && msg.state && typeof msg.state === "object") {
      updateCtrl.onUpdateEvent(msg.state);
    } else if (type === "mcp:activity") {
      handleMcpActivity(msg);
    }
  }
  var aiPillTimer = null;
  var aiTabTimerMap = /* @__PURE__ */ new Map();
  function handleMcpActivity(msg) {
    const tool = String(msg.tool || "command");
    const host = String(msg.host || "");
    const sessionId = String(msg.sessionId || "");
    const pill = document.getElementById("ai-activity-pill");
    const textSpan = document.getElementById("ai-activity-text");
    if (pill && textSpan) {
      const hostHint = host ? ` \xB7 ${host}` : "";
      textSpan.textContent = `\u{1F916} AI: [${tool}]${hostHint}`;
      pill.classList.remove("hidden");
      if (aiPillTimer !== null) {
        window.clearTimeout(aiPillTimer);
      }
      aiPillTimer = window.setTimeout(() => {
        pill.classList.add("hidden");
        aiPillTimer = null;
      }, 3500);
    }
    let targetSessionId = sessionId;
    if (!targetSessionId && host) {
      const needle = host.toLowerCase();
      for (const [id, tab] of tabs) {
        if (!tab.closed && (tab.info.hostId === host || tab.info.alias.toLowerCase() === needle)) {
          targetSessionId = id;
          break;
        }
      }
    }
    if (targetSessionId) {
      const tabElem = Array.from(document.querySelectorAll(".tab-chip")).find(
        (el) => el.dataset.id === targetSessionId
      );
      if (tabElem) {
        tabElem.classList.add("ai-active");
        const existingTimer = aiTabTimerMap.get(targetSessionId);
        if (existingTimer !== void 0) {
          window.clearTimeout(existingTimer);
        }
        const idForTimer = targetSessionId;
        const timer = window.setTimeout(() => {
          tabElem.classList.remove("ai-active");
          aiTabTimerMap.delete(idForTimer);
        }, 3500);
        aiTabTimerMap.set(targetSessionId, timer);
      }
    }
  }
  var BUILTIN_QUICK_OPS = [
    { icon: "\u{1F4CA}", name: "\u7CFB\u7EDF\u8D1F\u8F7D\u4E0E\u5185\u5B58", category: "\u7CFB\u7EDF", command: "uptime; free -h", isBuiltin: true },
    { icon: "\u26A1", name: "CPU \u5360\u7528 Top10", category: "\u6392\u67E5", command: "ps aux --sort=-%cpu | head -n 11", isBuiltin: true },
    { icon: "\u{1F9E0}", name: "\u5185\u5B58\u5360\u7528 Top10", category: "\u6392\u67E5", command: "ps aux --sort=-%mem | head -n 11", isBuiltin: true },
    { icon: "\u{1F50C}", name: "\u76D1\u542C\u7AEF\u53E3\u4E0E\u8FDB\u7A0B", category: "\u7F51\u7EDC", command: "ss -tulpn 2>/dev/null || netstat -tulpn", isBuiltin: true },
    { icon: "\u{1F310}", name: "\u7F51\u5361\u4E0E\u672C\u673AIP", category: "\u7F51\u7EDC", command: "ip -br a 2>/dev/null || ifconfig", isBuiltin: true },
    { icon: "\u{1F433}", name: "Docker \u5BB9\u5668\u72B6\u6001", category: "\u5BB9\u5668", command: 'docker ps --format "table {{.Names}}	{{.Status}}	{{.Ports}}" 2>/dev/null || podman ps', isBuiltin: true },
    { icon: "\u{1F4DC}", name: "\u6700\u65B0\u5BB9\u5668\u8FD0\u884C\u65E5\u5FD7", category: "\u5BB9\u5668", command: "docker ps -lq | xargs -r docker logs --tail 40", isBuiltin: true },
    { icon: "\u{1F4E6}", name: "Git \u5206\u652F\u4E0E\u72B6\u6001", category: "Git", command: 'git status -sb 2>/dev/null || echo "\u975E Git \u4ED3\u5E93"', isBuiltin: true },
    { icon: "\u{1F33F}", name: "Git \u6700\u8FD1\u63D0\u4EA4\u6811", category: "Git", command: 'git log --oneline -n 10 --graph 2>/dev/null || echo "\u975E Git \u4ED3\u5E93"', isBuiltin: true },
    { icon: "\u{1F4BE}", name: "\u78C1\u76D8\u6302\u8F7D\u4E0E\u7A7A\u95F4", category: "\u78C1\u76D8", command: "df -hT", isBuiltin: true },
    { icon: "\u{1F50D}", name: "\u5F53\u524D\u76EE\u5F55\u5927\u6587\u4EF6 Top10", category: "\u78C1\u76D8", command: "du -ah -d 1 . 2>/dev/null | sort -rh | head -n 10", isBuiltin: true },
    { icon: "\u{1F6A8}", name: "\u7CFB\u7EDF\u6838\u5FC3\u9519\u8BEF\u65E5\u5FD7", category: "\u7CFB\u7EDF", command: "journalctl -p 3 -xb -n 30 --no-pager 2>/dev/null || dmesg | tail -n 30", isBuiltin: true }
  ];
  var quickOpsAllItems = [...BUILTIN_QUICK_OPS];
  var activeQuickOpsCategory = "";
  var quickOpsQuery = "";
  function paintQuickOps() {
    const catsEl = document.getElementById("quick-ops-cats");
    const container = document.getElementById("quick-ops-list");
    if (!container) return;
    const categories = collectSnippetCategories(quickOpsAllItems);
    if (activeQuickOpsCategory && !categories.some((c) => c.toLowerCase() === activeQuickOpsCategory.toLowerCase())) {
      activeQuickOpsCategory = "";
    }
    if (catsEl) {
      const chips = [];
      const makeCatChip = (label, value) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "ops-cat-chip";
        btn.setAttribute("role", "tab");
        const active = activeQuickOpsCategory.toLowerCase() === value.toLowerCase();
        btn.classList.toggle("active", active);
        btn.setAttribute("aria-selected", active ? "true" : "false");
        btn.textContent = label;
        btn.addEventListener("click", (event) => {
          event.stopPropagation();
          activeQuickOpsCategory = value;
          paintQuickOps();
        });
        return btn;
      };
      chips.push(makeCatChip("\u5168\u90E8", ""));
      for (const cat of categories) {
        chips.push(makeCatChip(cat, cat));
      }
      catsEl.replaceChildren(...chips);
    }
    container.textContent = "";
    const visible = filterQuickOps(quickOpsAllItems, activeQuickOpsCategory, quickOpsQuery);
    if (visible.length === 0) {
      const empty = document.createElement("div");
      empty.className = "ops-empty-hint";
      empty.textContent = quickOpsQuery.trim() ? "\u6CA1\u6709\u5339\u914D\u7684\u5FEB\u6377\u6307\u4EE4\uFF0C\u53EF\u5C1D\u8BD5\u6E05\u7A7A\u641C\u7D22\u6216\u5207\u6362\u5206\u7C7B\u3002" : "\u5F53\u524D\u5206\u7C7B\u4E0B\u6682\u65E0\u5FEB\u6377\u6307\u4EE4\u3002";
      container.appendChild(empty);
      return;
    }
    for (const op of visible) {
      const chip = document.createElement("div");
      chip.className = "quick-chip";
      chip.title = `${op.name} [${op.category}]:
${op.command}`;
      const iconSpan = document.createElement("span");
      iconSpan.className = "chip-icon";
      iconSpan.textContent = op.icon;
      const nameSpan = document.createElement("span");
      nameSpan.className = "chip-name";
      nameSpan.textContent = op.name;
      const catSpan = document.createElement("span");
      catSpan.className = "chip-cat-badge";
      catSpan.textContent = op.category;
      chip.append(iconSpan, nameSpan, catSpan);
      if (op.id) {
        const del = document.createElement("button");
        del.type = "button";
        del.className = "chip-del";
        del.textContent = "\xD7";
        del.title = `\u5220\u9664\u300C${op.name}\u300D`;
        del.setAttribute("aria-label", `\u5220\u9664\u5FEB\u6377\u547D\u4EE4 ${op.name}`);
        del.addEventListener("click", (event) => {
          event.stopPropagation();
          void (async () => {
            const ok = await confirmAction(`\u5220\u9664\u5FEB\u6377\u547D\u4EE4\u300C${op.name}\u300D\uFF1F`, "\u8FD9\u6761\u547D\u4EE4\u4F1A\u4ECE\u672C\u673A\u7684\u5FEB\u6377\u547D\u4EE4\u91CC\u79FB\u9664\u3002");
            if (!ok || !op.id) return;
            try {
              await webApi.deleteSnippet(op.id);
              await renderQuickOpsBar();
            } catch (err) {
              showToast(err instanceof Error ? err.message : "\u5220\u9664\u5FEB\u6377\u547D\u4EE4\u5931\u8D25", "error");
            }
          })();
        });
        chip.append(del);
      }
      chip.addEventListener("click", () => {
        if (!activeId) {
          showToast("\u8BF7\u5148\u6253\u5F00\u6216\u9009\u4E2D\u4E00\u4E2A\u7EC8\u7AEF\u4F1A\u8BDD", "error");
          return;
        }
        sendQuickCommand(op.command);
        document.getElementById("nav-ops-menu")?.classList.add("hidden");
        switchView("terminal");
      });
      container.appendChild(chip);
    }
  }
  async function renderQuickOpsBar() {
    const container = document.getElementById("quick-ops-list");
    if (!container) return;
    let userSnippets = [];
    try {
      userSnippets = await webApi.listSnippets();
    } catch {
    }
    const items = [...BUILTIN_QUICK_OPS];
    for (const s of userSnippets) {
      items.push({
        icon: "\u26A1",
        name: s.name,
        category: s.category || "\u81EA\u5B9A\u4E49",
        command: s.command,
        isBuiltin: false,
        id: s.id
      });
    }
    quickOpsAllItems = items;
    paintQuickOps();
  }
  async function refreshLive(kind) {
    if (kind === "snippets" || kind === "disk") {
      void renderQuickOpsBar();
    }
    if (kind === "history" || kind === "disk") await monCtrl.refreshHistory();
    if (kind === "settings" || kind === "disk") await applySettings();
    if (kind === "tunnels" || kind === "disk") monCtrl.refreshTunnelsIfOpen();
    if (kind === "hosts" || kind === "disk" || kind === "") await treeCtrl.refresh();
  }
  var ws = connectWs(handleWsEvent, () => {
    void refreshLive("disk");
  });
  function tabModels() {
    return Array.from(tabs.entries()).map(([id, tab]) => ({
      id,
      kind: tab.info.kind === "local" ? "local" : "ssh",
      closed: tab.closed
    }));
  }
  var lastLinkDownNotice = 0;
  function dispatchInput(ids, data) {
    const delivery = inputDelivery(ids.length > 0, ws.readyState === WebSocket.OPEN);
    if (delivery === "no-terminal") return;
    if (delivery === "link-down") {
      const now = Date.now();
      if (data && shouldNotifyLinkDown(lastLinkDownNotice, now)) {
        lastLinkDownNotice = now;
        showToast("\u548C\u672C\u673A\u5DE5\u4F5C\u53F0\u6682\u65F6\u65AD\u5F00\uFF0C\u521A\u624D\u7684\u8F93\u5165\u6CA1\u6709\u53D1\u51FA", "error");
      }
      return;
    }
    if (ids.length === 1) {
      ws.send(JSON.stringify({ type: "term:input", sessionId: ids[0], data }));
      return;
    }
    ws.send(JSON.stringify({ type: "term:broadcast", sessionIds: ids, data }));
  }
  function inputRecipients(sourceId) {
    return keystrokeRecipients(sourceId, tabModels(), Array.from(broadcastChecked), broadcastOn());
  }
  function sendQuickCommand(command) {
    if (!activeId) return;
    const ids = inputRecipients(activeId);
    if (!ids.length) {
      showToast("\u5F53\u524D\u7EC8\u7AEF\u5DF2\u65AD\u5F00\uFF0C\u547D\u4EE4\u6CA1\u6709\u53D1\u51FA", "error");
      return;
    }
    if (!quickCommandInput(command)) {
      showToast("\u8FD9\u6761\u5FEB\u6377\u547D\u4EE4\u662F\u7A7A\u7684", "error");
      return;
    }
    for (const id of ids) {
      const shell = tabs.get(id)?.info.shell === "powershell" ? "powershell" : "posix";
      dispatchInput([id], quickCommandInput(command, shell));
    }
  }
  function sendInput(data) {
    if (!activeId) return;
    const ids = inputRecipients(activeId);
    if (!ids.length) {
      showToast("\u5F53\u524D\u7EC8\u7AEF\u5DF2\u65AD\u5F00\uFF0C\u547D\u4EE4\u6CA1\u6709\u53D1\u51FA", "error");
      return;
    }
    dispatchInput(ids, data);
  }
  function sendToActive(data) {
    dispatchInput(broadcastRecipients(activeId, tabModels(), [], false), data);
  }
  function fillCommand(cmd) {
    const text = cmd.replace(/[\r\n]+$/, "");
    if (!text) return;
    switchView("terminal");
    document.getElementById("nav-ops-menu")?.classList.add("hidden");
    if (!activeId || tabs.get(activeId)?.closed) {
      showToast("\u5148\u6253\u5F00\u4E00\u4E2A\u4ECD\u8FDE\u63A5\u7684\u7EC8\u7AEF\uFF0C\u518D\u628A\u547D\u4EE4\u586B\u8FDB\u53BB", "error");
      return;
    }
    sendToActive(text);
  }
  function showTerminalContextMenu(x, y, sessionId) {
    const menu = document.getElementById("terminal-context-menu");
    const tab = tabs.get(sessionId);
    if (!menu || !tab) return;
    const copyItem = document.getElementById("ctx-copy");
    if (copyItem) {
      const hasSel = tab.term.hasSelection();
      copyItem.classList.toggle("disabled", !hasSel);
    }
    menu.classList.remove("hidden");
    const menuWidth = 200;
    const menuHeight = 220;
    const posX = x + menuWidth > window.innerWidth ? Math.max(10, window.innerWidth - menuWidth - 10) : x;
    const posY = y + menuHeight > window.innerHeight ? Math.max(10, window.innerHeight - menuHeight - 10) : y;
    menu.style.left = `${posX}px`;
    menu.style.top = `${posY}px`;
  }
  function confirmMultilinePaste(sessionId, text) {
    const tab = tabs.get(sessionId);
    const dlg = document.getElementById("paste-confirm-dialog");
    const form = document.getElementById("paste-confirm-form");
    if (!tab || !dlg || !form) return;
    const preview = document.getElementById("paste-confirm-preview");
    const hint = document.getElementById("paste-confirm-hint");
    const cancelBtn = document.getElementById("cancel-paste-btn");
    const lines = text.split(/\r?\n/).filter((line) => line.trim().length > 0);
    if (hint) hint.textContent = `\u68C0\u6D4B\u5230\u526A\u8D34\u677F\u5305\u542B ${lines.length} \u884C\u6587\u672C/\u547D\u4EE4\uFF0C\u76F4\u63A5\u7C98\u8D34\u5C06\u7ACB\u5373\u5411\u7EC8\u7AEF\u63D0\u4EA4\u6267\u884C\uFF1A`;
    if (preview) preview.textContent = text;
    let settled = false;
    const finish = (choice) => {
      const action = settlePaste(settled, choice);
      if (action === "ignore") return;
      settled = true;
      form.removeEventListener("submit", onConfirm);
      cancelBtn?.removeEventListener("click", onCancel);
      dlg.removeEventListener("cancel", onEscape);
      if (dlg.open) dlg.close();
      if (action === "send") sendInput(text);
      tab.term.focus();
    };
    const onConfirm = (event) => {
      event.preventDefault();
      finish("send");
    };
    const onCancel = () => finish("dismiss");
    const onEscape = (event) => {
      event.preventDefault();
      finish("dismiss");
    };
    form.addEventListener("submit", onConfirm);
    cancelBtn?.addEventListener("click", onCancel);
    dlg.addEventListener("cancel", onEscape);
    dlg.showModal();
  }
  async function handleTerminalPaste(sessionId) {
    const tab = tabs.get(sessionId);
    if (!tab) return;
    let text = "";
    try {
      text = await navigator.clipboard.readText();
    } catch {
      showToast("\u65E0\u6CD5\u8BFB\u53D6\u7CFB\u7EDF\u526A\u8D34\u677F\uFF0C\u8BF7\u4F7F\u7528\u5FEB\u6377\u952E Ctrl+V", "error");
      return;
    }
    if (!text) return;
    if (pasteNeedsConfirm(text)) {
      confirmMultilinePaste(sessionId, text);
      return;
    }
    sendInput(text);
    tab.term.focus();
  }
  function createTermInstance(info, focusIfExisting = true) {
    if (tabs.has(info.sessionId)) {
      if (focusIfExisting) {
        selectTab(info.sessionId);
      }
      return;
    }
    const stage2 = document.getElementById("terminal-stage");
    const slot = document.createElement("div");
    slot.className = "term-slot hidden";
    slot.addEventListener("pointerdown", () => {
      if (activeId !== info.sessionId) {
        selectTab(info.sessionId);
      }
    });
    slot.addEventListener("mouseup", () => {
      const t = tabs.get(info.sessionId);
      if (t && t.term.hasSelection()) {
        const sel = t.term.getSelection();
        if (sel && sel.trim().length > 0) {
          void navigator.clipboard.writeText(sel).catch(() => {
          });
        }
      }
    });
    slot.addEventListener("paste", (event) => {
      const data = event.clipboardData;
      const text = data?.getData("text/plain") || data?.getData("text") || "";
      if (!pasteNeedsConfirm(text)) return;
      event.preventDefault();
      event.stopPropagation();
      confirmMultilinePaste(info.sessionId, text);
    }, true);
    slot.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      if (activeId !== info.sessionId) {
        selectTab(info.sessionId);
      }
      showTerminalContextMenu(e.clientX, e.clientY, info.sessionId);
    });
    stage2.appendChild(slot);
    const term = new import_xterm.Terminal({
      fontFamily: currentTermFont(),
      fontSize,
      fontWeight: 400,
      fontWeightBold: 600,
      lineHeight: 1.15,
      letterSpacing: 0,
      cursorBlink: true,
      cursorStyle: "bar",
      cursorWidth: 2,
      // 本地管道终端开启换行归位；远端 SSH PTY 自己发 CR，不能再转换以免打乱网格
      convertEol: info.kind === "local",
      scrollback: 8e3,
      theme: termTheme()
    });
    const fit = new import_addon_fit.FitAddon();
    term.loadAddon(fit);
    const arrows = createArrowRepeat(term, info.kind);
    term.onRender(arrows.rendered);
    term.attachCustomKeyEventHandler((event) => {
      if (!arrows.allow(event)) {
        event.preventDefault();
        return false;
      }
      if (event.type !== "keydown") {
        return true;
      }
      if (event.ctrlKey || event.metaKey) {
        const lower = event.key.toLowerCase();
        if (event.key === "PageUp" || event.key === "PageDown" || event.key === "\\" || lower === "f" || lower === "v") {
          return false;
        }
        if (lower === "c" && !event.shiftKey && term.hasSelection()) {
          const sel = term.getSelection();
          if (sel) {
            void navigator.clipboard.writeText(sel).catch(() => {
            });
            term.clearSelection();
          }
          return false;
        }
      }
      return true;
    });
    term.open(slot);
    const sourceId = info.sessionId;
    const dataSub = term.onData((data) => {
      dispatchInput(inputRecipients(sourceId), data);
    });
    const output = createTerminalOutput(term, info.kind === "ssh" ? "ssh" : "local");
    tabs.set(info.sessionId, { info, term, output, fit, slot, metrics: null, closed: false, dataSub, lastResize: null });
    treeCtrl.render();
    selectTab(info.sessionId);
  }
  function isTerminalViewActive() {
    const viewTerm = document.getElementById("view-terminal");
    return Boolean(viewTerm && viewTerm.classList.contains("active"));
  }
  function fitTab(tab) {
    if (!shouldMeasureTerminal(isTerminalViewActive(), tab.slot.classList.contains("hidden"))) return;
    const stage2 = document.getElementById("terminal-stage");
    if (!stage2 || stage2.clientWidth < 100 || stage2.clientHeight < 50) return;
    tab.fit.fit();
    const next = resizeIfChanged(tab.lastResize, tab.term.cols, tab.term.rows);
    if (!next || tab.closed || ws.readyState !== WebSocket.OPEN) return;
    tab.lastResize = next;
    ws.send(JSON.stringify({ type: "term:resize", sessionId: tab.info.sessionId, cols: next.cols, rows: next.rows }));
  }
  function measureGrid() {
    const stage2 = document.getElementById("terminal-stage");
    if (!stage2) return { cols: 100, rows: 28 };
    if (activeId) {
      const activeTab = tabs.get(activeId);
      if (activeTab && activeTab.term.cols >= 20 && activeTab.term.rows >= 5) {
        return { cols: activeTab.term.cols, rows: activeTab.term.rows };
      }
    }
    const stageWidth = stage2.clientWidth;
    const stageHeight = stage2.clientHeight;
    if (stageWidth > 100 && stageHeight > 50) {
      const estCols = Math.max(40, Math.min(300, Math.floor((stageWidth - 28) / 8.5)));
      const estRows = Math.max(10, Math.min(150, Math.floor((stageHeight - 24) / 17)));
      return { cols: estCols, rows: estRows };
    }
    return { cols: 100, rows: 28 };
  }
  function updateNavHostBadge(tab) {
    const dot = document.getElementById("nav-host-dot");
    const aliasEl = document.getElementById("nav-host-alias");
    const ipEl = document.getElementById("nav-host-ip");
    if (!dot || !aliasEl || !ipEl) return;
    if (!tab) {
      dot.className = "status-dot disconnected";
      aliasEl.textContent = "\u672A\u8FDE\u63A5\u4E3B\u673A";
      ipEl.textContent = "";
      return;
    }
    const who = tab.info.kind === "local" ? "\u672C\u673A\u7EC8\u7AEF" : `${tab.info.username}@${tab.info.host}`;
    if (tab.closed) {
      dot.className = "status-dot closed";
      aliasEl.textContent = tab.info.kind === "local" ? "\u672C\u673A\u7EC8\u7AEF" : tab.info.alias;
      ipEl.textContent = `${who} \u5DF2\u65AD\u5F00`;
    } else {
      dot.className = "status-dot connected";
      aliasEl.textContent = tab.info.kind === "local" ? "\u672C\u673A\u7EC8\u7AEF" : tab.info.alias;
      ipEl.textContent = who;
    }
  }
  function updateSessionContext() {
    const el = document.getElementById("session-context");
    const tab = activeId ? tabs.get(activeId) : void 0;
    updateNavHostBadge(tab);
    if (!el) return;
    if (!tab) {
      el.textContent = "\u6CA1\u6709\u9009\u4E2D\u7684\u4F1A\u8BDD";
      return;
    }
    const who = tab.info.kind === "local" ? "\u672C\u673A\u7EC8\u7AEF" : `${tab.info.username}@${tab.info.host}`;
    let text = tab.closed ? `${who} \xB7 \u5DF2\u65AD\u5F00` : who;
    if (currentView === "sftp" && tab.info.kind === "ssh" && !tab.closed) {
      text += ` \xB7 ${sftpCtrl.currentPath()}`;
    }
    el.textContent = text;
  }
  function setViewTab(id, selected) {
    const btn = document.getElementById(id);
    btn?.classList.toggle("active", selected);
    btn?.setAttribute("aria-selected", selected ? "true" : "false");
  }
  var isSftpSideSplit = false;
  function toggleSftpSideSplit(force) {
    isSftpSideSplit = force !== void 0 ? force : !isSftpSideSplit;
    if (isSftpSideSplit && currentView !== "terminal") {
      switchView("terminal");
      return;
    }
    applySplitVisibility();
  }
  function applySplitVisibility() {
    const vis = resolveSplitVisibility({
      sftpSideSplit: isSftpSideSplit,
      currentView
    });
    const viewStack = document.querySelector(".view-stack");
    const viewTerm = document.getElementById("view-terminal");
    const viewSftp = document.getElementById("view-sftp");
    const viewMon = document.getElementById("view-monitor");
    const actionText = document.getElementById("sftp-split-action-text");
    const splitIcon = document.getElementById("sftp-split-icon");
    const navSplitBtn = document.getElementById("nav-btn-split-toggle");
    if (actionText) actionText.textContent = vis.menuActionText;
    if (splitIcon) splitIcon.textContent = isSftpSideSplit ? "\u2715" : "\u25EB";
    const isSplitActiveInView = vis.isSplitActive && currentView === "terminal";
    viewStack?.classList.toggle("split-term-sftp", isSplitActiveInView);
    if (navSplitBtn) {
      navSplitBtn.classList.toggle("active", isSplitActiveInView);
      navSplitBtn.title = isSplitActiveInView ? "\u5173\u95ED\u5E76\u6392\u5206\u5C4F\uFF0C\u8FD8\u539F\u5355\u5C4F\u7EC8\u7AEF (Ctrl+\\)" : "\u4E00\u952E\u5E76\u6392\u5206\u5C4F\uFF1A\u5728\u53F3\u4FA7\u540C\u5C4F\u5C55\u793A\u6587\u4EF6\u7BA1\u7406 (Ctrl+\\)";
    }
    if (isSplitActiveInView) {
      viewTerm?.classList.add("active");
      viewSftp?.classList.add("active");
      viewMon?.classList.remove("active");
      setViewTab("nav-btn-terminal", true);
      setViewTab("nav-btn-sftp", true);
      setViewTab("nav-btn-monitor", false);
      sftpCtrl.syncSession();
    } else {
      viewTerm?.classList.toggle("active", vis.showTerminal);
      viewSftp?.classList.toggle("active", vis.showSftp);
      viewMon?.classList.toggle("active", vis.showMonitor);
      setViewTab("nav-btn-terminal", currentView === "terminal");
      setViewTab("nav-btn-sftp", currentView === "sftp");
      setViewTab("nav-btn-monitor", currentView === "monitor");
    }
    requestAnimationFrame(() => {
      fitVisibleTabs();
      if (activeId) {
        const tab = tabs.get(activeId);
        if (tab && !tab.closed) {
          tab.term.focus();
          tab.term.refresh(0, tab.term.rows - 1);
        }
      }
    });
  }
  function switchView(view) {
    currentView = view;
    document.querySelector(".app")?.setAttribute("data-view", view);
    applySplitVisibility();
    if (view === "sftp" || view === "terminal" && isSftpSideSplit) {
      sftpCtrl.syncSession();
    } else if (view === "monitor") {
      const tab = activeId ? tabs.get(activeId) : void 0;
      showMetricsFor(tab);
    }
    updateSessionContext();
  }
  function showMetricsFor(tab) {
    if (!tab || tab.closed || tab.info.kind !== "ssh") {
      monCtrl.renderMetrics(null, "idle");
      return;
    }
    monCtrl.renderMetrics(tab.metrics, tab.metrics ? "live" : "sampling");
  }
  function markClosed(sessionId) {
    const tab = tabs.get(sessionId);
    if (!tab || tab.closed) return;
    tab.closed = true;
    broadcastChecked.delete(sessionId);
    void tab.output(new TextEncoder().encode("\r\n\x1B[33m[\u4F1A\u8BDD\u5DF2\u65AD\u5F00]\x1B[0m\r\n"));
    if (activeId === sessionId) {
      showMetricsFor(tab);
      sftpCtrl.syncSession();
      updateSessionContext();
    }
    renderTabs();
  }
  function setSplitMode(mode) {
    if (mode !== "single" && tabs.size < 2) {
      showToast("\u5206\u5C4F\u9700\u8981\u81F3\u5C11\u6253\u5F00 2 \u4E2A\u7EC8\u7AEF\u4F1A\u8BDD");
      return;
    }
    currentSplitMode = mode;
    updateSplitControls();
    updateSplitLayout();
  }
  function updateSplitControls() {
    document.getElementById("split-single")?.classList.toggle("active", currentSplitMode === "single");
    document.getElementById("split-horizontal")?.classList.toggle("active", currentSplitMode === "horizontal");
    document.getElementById("split-vertical")?.classList.toggle("active", currentSplitMode === "vertical");
  }
  function fitVisibleTabs() {
    if (!isTerminalViewActive()) return;
    if (activeId) {
      const tab = tabs.get(activeId);
      if (tab) fitTab(tab);
    }
    if (currentSplitMode !== "single" && secondaryId && secondaryId !== activeId) {
      const secTab = tabs.get(secondaryId);
      if (secTab) fitTab(secTab);
    }
  }
  function updateSplitLayout() {
    const stageEl = document.getElementById("terminal-stage");
    if (!stageEl) return;
    if (currentSplitMode !== "single" && tabs.size < 2) {
      currentSplitMode = "single";
      updateSplitControls();
    }
    if (currentSplitMode !== "single") {
      if (!secondaryId || !tabs.has(secondaryId) || secondaryId === activeId) {
        const other = Array.from(tabs.keys()).find((id) => id !== activeId);
        secondaryId = other ?? null;
      }
    } else {
      secondaryId = null;
    }
    if (currentSplitMode !== "single" && !secondaryId) {
      currentSplitMode = "single";
      updateSplitControls();
    }
    stageEl.classList.toggle("split-h", currentSplitMode === "horizontal");
    stageEl.classList.toggle("split-v", currentSplitMode === "vertical");
    for (const [id, tab] of tabs) {
      const isPrimary = id === activeId;
      const isSecondary = currentSplitMode !== "single" && id === secondaryId;
      const isVisible = isPrimary || isSecondary;
      tab.slot.classList.toggle("hidden", !isVisible);
      tab.slot.classList.toggle("active-pane", isPrimary);
      if (isVisible) {
        fitTab(tab);
        if (isPrimary) {
          if (currentView === "terminal") tab.term.focus();
          showMetricsFor(tab);
        }
      }
    }
    renderTabs();
    sftpCtrl.syncSession();
  }
  function selectTab(sessionId) {
    if (!sessionId) {
      activeId = null;
      secondaryId = null;
      currentSplitMode = "single";
      updateSplitControls();
      showIdleEmpty();
      monCtrl.renderMetrics(null, "idle");
      renderTabs();
      sftpCtrl.syncSession();
      updateSessionContext();
      return;
    }
    const chosen = tabs.get(sessionId);
    if (chosen?.info.hostId) markSelectedHost(chosen.info.hostId);
    document.getElementById("term-empty")?.classList.add("hidden");
    if (currentSplitMode !== "single") {
      if (sessionId === secondaryId) {
        const prevActive = activeId;
        activeId = sessionId;
        secondaryId = prevActive;
      } else {
        activeId = sessionId;
        if (secondaryId === activeId) {
          const other = Array.from(tabs.keys()).find((id) => id !== activeId);
          secondaryId = other ?? null;
        }
      }
      updateSplitLayout();
    } else {
      activeId = sessionId;
      secondaryId = null;
      for (const [id, tab] of tabs) {
        const isAct = id === activeId;
        tab.slot.classList.toggle("hidden", !isAct);
        tab.slot.classList.toggle("active-pane", isAct);
        if (isAct) {
          fitTab(tab);
          if (currentView === "terminal") {
            tab.term.focus();
          }
          showMetricsFor(tab);
        }
      }
      renderTabs();
      sftpCtrl.syncSession();
    }
    updateSessionContext();
  }
  function cycleTab(direction) {
    const tabIds = Array.from(tabs.keys());
    if (tabIds.length <= 1) return;
    const currentIdx = activeId ? tabIds.indexOf(activeId) : -1;
    let targetIdx;
    if (direction === "next") {
      targetIdx = currentIdx >= 0 ? (currentIdx + 1) % tabIds.length : 0;
    } else {
      targetIdx = currentIdx >= 0 ? (currentIdx - 1 + tabIds.length) % tabIds.length : tabIds.length - 1;
    }
    selectTab(tabIds[targetIdx]);
  }
  function broadcastOn() {
    return document.getElementById("broadcast-toggle")?.checked ?? false;
  }
  function renderTabs() {
    const bar = document.getElementById("tabs");
    bar.textContent = "";
    for (const [id, tab] of tabs) {
      const isPrimary = id === activeId;
      const isSecondary = currentSplitMode !== "single" && id === secondaryId;
      const chip = document.createElement("div");
      chip.className = `tab-chip${isPrimary ? " active" : ""}${tab.closed ? " closed" : ""}`;
      chip.dataset.id = id;
      chip.setAttribute("role", "tab");
      chip.setAttribute("aria-selected", isPrimary ? "true" : "false");
      if (broadcastOn() && !tab.closed) {
        const box = document.createElement("input");
        box.type = "checkbox";
        box.className = "tab-bcast";
        const isCurrent = id === activeId;
        const local = tab.info.kind === "local";
        box.title = isCurrent ? "\u5F53\u524D\u7EC8\u7AEF\u603B\u4F1A\u6536\u5230" : local ? "\u52FE\u9009\u540E\uFF0C\u5E7F\u64AD\u624D\u4F1A\u8FDB\u5165\u8FD9\u4E2A\u672C\u673A\u7EC8\u7AEF" : "\u52FE\u9009\u540E\uFF0C\u5E7F\u64AD\u4F1A\u8FDB\u5165\u8FD9\u4E2A\u4F1A\u8BDD";
        box.checked = isCurrent || broadcastChecked.has(id);
        box.disabled = isCurrent;
        box.addEventListener("click", (event) => event.stopPropagation());
        box.addEventListener("change", () => {
          if (box.checked) broadcastChecked.add(id);
          else broadcastChecked.delete(id);
        });
        chip.appendChild(box);
      }
      const dot = document.createElement("span");
      dot.className = "tab-dot";
      const label = document.createElement("span");
      label.textContent = tab.info.kind === "local" ? "\u672C\u673A" : sessionTabLabels().get(id) ?? tab.info.alias;
      chip.append(dot, label);
      if (currentSplitMode !== "single") {
        if (isPrimary) {
          const badge = document.createElement("span");
          badge.className = "pane-badge primary";
          badge.textContent = "\u4E3B\u5C4F";
          chip.appendChild(badge);
        } else if (isSecondary) {
          const badge = document.createElement("span");
          badge.className = "pane-badge secondary";
          badge.textContent = "\u526F\u5C4F";
          chip.appendChild(badge);
        }
      }
      if (tab.closed && tab.info.kind === "ssh" && tab.info.hostId) {
        const reconnect = document.createElement("button");
        reconnect.type = "button";
        reconnect.className = "tab-reconnect";
        reconnect.textContent = "\u91CD\u8FDE";
        const closedId = id;
        reconnect.addEventListener("click", (event) => {
          event.stopPropagation();
          void reconnectClosedTab(closedId);
        });
        chip.appendChild(reconnect);
      }
      const closeBtn = document.createElement("button");
      closeBtn.type = "button";
      closeBtn.textContent = "\xD7";
      closeBtn.setAttribute("aria-label", "\u5173\u95ED\u4F1A\u8BDD");
      closeBtn.style.padding = "0 4px";
      closeBtn.addEventListener("click", (e) => {
        e.stopPropagation();
        void closeTab(id);
      });
      chip.appendChild(closeBtn);
      chip.addEventListener("click", () => selectTab(id));
      bar.appendChild(chip);
    }
    for (const [hostId, pending] of pendingConnections) {
      const chip = document.createElement("div");
      chip.className = "tab-chip connecting active";
      const dot = document.createElement("span");
      dot.className = "tab-dot spin";
      const label = document.createElement("span");
      label.textContent = `${pending.alias}\uFF08${pending.detail}\uFF09`;
      chip.append(dot, label);
      if (!pending.cancelled) {
        const cancel = document.createElement("button");
        cancel.type = "button";
        cancel.className = "tab-reconnect";
        cancel.textContent = "\u53D6\u6D88";
        cancel.addEventListener("click", (event) => {
          event.stopPropagation();
          cancelConnect(hostId);
        });
        chip.appendChild(cancel);
      }
      bar.appendChild(chip);
    }
  }
  async function disposeTab(sessionId, selectFallback) {
    const tab = tabs.get(sessionId);
    if (!tab) return;
    const existingAiTimer = aiTabTimerMap.get(sessionId);
    if (existingAiTimer) {
      clearTimeout(existingAiTimer);
      aiTabTimerMap.delete(sessionId);
    }
    try {
      await webApi.closeSession(sessionId);
    } catch {
    }
    tab.dataSub.dispose();
    tab.term.dispose();
    tab.slot.remove();
    tabs.delete(sessionId);
    broadcastChecked.delete(sessionId);
    if (secondaryId === sessionId) secondaryId = null;
    if (tabs.size < 2 && currentSplitMode !== "single") {
      currentSplitMode = "single";
      updateSplitControls();
      document.getElementById("terminal-stage")?.classList.remove("split-h", "split-v");
    }
    treeCtrl.render();
    if (activeId === sessionId) {
      if (selectFallback) selectTab(Array.from(tabs.keys()).pop() ?? null);
      else {
        activeId = null;
        renderTabs();
        updateSessionContext();
        if (tabs.size === 0) showIdleEmpty();
      }
    } else if (selectFallback) {
      updateSplitLayout();
    } else {
      renderTabs();
    }
  }
  async function closeTab(sessionId) {
    await disposeTab(sessionId, true);
  }
  function jumpPhrase(hostId) {
    const host = treeCtrl.hosts.find((item) => item.id === hostId);
    if (!host?.jumpHostId) return "";
    const jump = treeCtrl.hosts.find((item) => item.id === host.jumpHostId);
    return jump ? `\u7ECF\u8DF3\u677F\u673A ${jump.alias}` : "\u7ECF\u8DF3\u677F\u673A";
  }
  function showIdleEmpty() {
    const el = document.getElementById("term-empty");
    if (!el) return;
    el.classList.remove("hidden");
    el.replaceChildren();
    const title = document.createElement("p");
    title.className = "empty-kicker";
    title.textContent = "\u6CA1\u6709\u6253\u5F00\u7684\u7EC8\u7AEF";
    const sub = document.createElement("p");
    sub.textContent = "\u53CC\u51FB\u5DE6\u4FA7\u4E3B\u673A\uFF0C\u6216\u4F7F\u7528\u4E0A\u65B9\u300C\u672C\u673A\u7EC8\u7AEF\u300D\u3002";
    el.append(title, sub);
  }
  function showConnectEmpty(title, sub, isError = false) {
    if (tabs.size > 0) return;
    const el = document.getElementById("term-empty");
    if (!el) return;
    el.classList.remove("hidden");
    el.replaceChildren();
    const heading = document.createElement("p");
    heading.className = "empty-kicker";
    heading.textContent = title;
    const detail = document.createElement("p");
    if (isError) detail.className = "empty-error";
    detail.textContent = sub;
    el.append(heading, detail);
  }
  function cancelConnect(hostId) {
    const pending = pendingConnections.get(hostId);
    if (!pending || pending.cancelled) return;
    pending.cancelled = true;
    pending.detail = "\u6B63\u5728\u53D6\u6D88";
    cancelledHostIds.add(hostId);
    pending.abort.abort();
    renderTabs();
    treeCtrl.render();
  }
  function sessionTabLabels() {
    return tabLabels(Array.from(tabs.values()).map((tab) => ({
      id: tab.info.sessionId,
      alias: tab.info.alias,
      hostId: tab.info.hostId ?? null
    })));
  }
  async function reconnectClosedTab(sessionId) {
    const tab = tabs.get(sessionId);
    const hostId = tab?.info.hostId;
    if (!tab?.closed || !hostId) return;
    if (pendingConnections.has(hostId)) return;
    await disposeTab(sessionId, true);
    await openSshTab(hostId, currentView === "terminal", "another");
  }
  async function openSshTab(hostId, showTerminal, intent = "reuse") {
    const plan = planSessionOpen(
      hostId,
      Array.from(tabs.values()).map((tab) => ({
        id: tab.info.sessionId,
        hostId: tab.info.hostId ?? null,
        closed: tab.closed
      })),
      pendingConnections.has(hostId),
      intent
    );
    const steps = sessionOpenSteps(plan);
    if (steps[0] === "focus" && plan.focusId) {
      selectTab(plan.focusId);
      return;
    }
    if (!steps.includes("connect")) return;
    cancelledHostIds.delete(hostId);
    const host = treeCtrl.hosts.find((item) => item.id === hostId);
    const alias = host?.alias ?? "\u8FDC\u7A0B\u4E3B\u673A";
    const via = jumpPhrase(hostId);
    const detail = via ? `\u6B63\u5728\u8FDE\u63A5\uFF0C${via}` : "\u6B63\u5728\u8FDE\u63A5";
    const abort = new AbortController();
    pendingConnections.set(hostId, { alias, detail, abort, cancelled: false });
    hostErrors.delete(hostId);
    selectedHostId = hostId;
    if (showTerminal) switchView("terminal");
    const target = host ? `${host.username}@${host.host}:${host.port}` : alias;
    showConnectEmpty(`\u6B63\u5728\u8FDE\u63A5 ${alias}`, via ? `${target} \xB7 ${via}` : target);
    renderTabs();
    treeCtrl.render();
    try {
      if (steps.includes("dispose") && plan.disposeId) {
        await disposeTab(plan.disposeId, true);
        if (abort.signal.aborted || pendingConnections.get(hostId)?.cancelled) {
          pendingConnections.delete(hostId);
          cancelledHostIds.delete(hostId);
          renderTabs();
          treeCtrl.render();
          if (tabs.size === 0) showIdleEmpty();
          return;
        }
      }
      const grid = measureGrid();
      const info = await webApi.openSession({ kind: "ssh", hostId, cols: grid.cols, rows: grid.rows }, abort.signal);
      if (!info.hostId) info.hostId = hostId;
      const pending = pendingConnections.get(hostId);
      if (pending?.cancelled || cancelledHostIds.has(hostId) || abort.signal.aborted) {
        pendingConnections.delete(hostId);
        cancelledHostIds.delete(hostId);
        await webApi.closeSession(info.sessionId).catch(() => void 0);
        renderTabs();
        treeCtrl.render();
        if (tabs.size === 0) showIdleEmpty();
        return;
      }
      pendingConnections.delete(hostId);
      hostErrors.delete(hostId);
      createTermInstance(info);
      const tab = tabs.get(info.sessionId);
      if (tab) requestAnimationFrame(() => fitTab(tab));
    } catch (err) {
      const pending = pendingConnections.get(hostId);
      pendingConnections.delete(hostId);
      if (abort.signal.aborted || pending?.cancelled) {
        renderTabs();
        treeCtrl.render();
        if (tabs.size === 0) showIdleEmpty();
        return;
      }
      const raw = err instanceof Error ? err.message : "\u8FDE\u63A5\u5931\u8D25";
      const message = via && !raw.includes("\u8DF3\u677F") ? `${via} \u8FDE\u63A5\u5931\u8D25\uFF1A${raw}` : raw;
      hostErrors.set(hostId, message);
      showConnectEmpty(`\u8FDE\u63A5 ${alias} \u5931\u8D25`, message, true);
      showToast(message, "error");
      renderTabs();
      treeCtrl.render();
    }
  }
  var findNeedle = "";
  var findSessionId = null;
  var findCursor = -1;
  var findHits = [];
  function setFindCount(text, title = "") {
    const el = document.getElementById("search-count");
    if (!el) return;
    el.textContent = text;
    el.title = title;
  }
  function collectHits(tab, needle) {
    const hits = [];
    const buf = tab.term.buffer.active;
    const lowered = needle.toLowerCase();
    for (let row = 0; row < buf.length; row += 1) {
      const line = (buf.getLine(row)?.translateToString() ?? "").toLowerCase();
      let from = 0;
      while (from < line.length) {
        const col = line.indexOf(lowered, from);
        if (col === -1) break;
        hits.push({ row, col });
        from = col + Math.max(1, lowered.length);
      }
    }
    return hits;
  }
  function findInActiveTerm(needle, forward = true) {
    const trimmed = needle.trim();
    if (!activeId || !trimmed) {
      setFindCount("");
      return;
    }
    const tab = tabs.get(activeId);
    if (!tab) return;
    if (trimmed !== findNeedle || activeId !== findSessionId) {
      findNeedle = trimmed;
      findSessionId = activeId;
      findHits = collectHits(tab, trimmed);
      findCursor = -1;
    }
    if (!findHits.length) {
      setFindCount("0/0", "\u6CA1\u6709\u5339\u914D");
      return;
    }
    const previous = findCursor;
    findCursor = nextFindIndex(findCursor, findHits.length, forward);
    const hit = findHits[findCursor];
    if (!hit) return;
    tab.term.scrollToLine(Math.max(0, hit.row - 3));
    tab.term.select(hit.col, hit.row, trimmed.length);
    const wrapped = previous >= 0 && (forward && findCursor < previous || !forward && findCursor > previous);
    setFindCount(`${findCursor + 1}/${findHits.length}`, wrapped ? "\u5DF2\u4ECE\u53E6\u4E00\u5934\u7EE7\u7EED" : "");
  }
  function closeFind() {
    document.getElementById("search-bar")?.classList.add("hidden");
    if (currentView === "terminal" && activeId) tabs.get(activeId)?.term.focus();
  }
  function openFind() {
    switchView("terminal");
    const bar = document.getElementById("search-bar");
    bar?.classList.remove("hidden");
    const input = document.getElementById("search-input");
    input?.focus();
    input?.select();
  }
  function bindGlobalUi() {
    document.getElementById("nav-btn-terminal")?.addEventListener("click", () => switchView("terminal"));
    document.getElementById("nav-btn-sftp")?.addEventListener("click", () => switchView("sftp"));
    document.getElementById("nav-btn-monitor")?.addEventListener("click", () => switchView("monitor"));
    const navBtnSftp = document.getElementById("nav-btn-sftp");
    const navSftpMenu = document.getElementById("nav-sftp-menu");
    const sftpSplitToggleItem = document.getElementById("sftp-split-toggle-item");
    const sftpSplitClose = document.getElementById("sftp-split-close");
    navBtnSftp?.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      const actionText = document.getElementById("sftp-split-action-text");
      const splitIcon = document.getElementById("sftp-split-icon");
      if (actionText) actionText.textContent = isSftpSideSplit ? "\u5173\u95ED\u53F3\u4FA7\u6587\u4EF6\u5206\u5C4F" : "\u5728\u53F3\u4FA7\u5206\u5C4F\u6253\u5F00\u6587\u4EF6";
      if (splitIcon) splitIcon.textContent = isSftpSideSplit ? "\u2715" : "\u25EB";
      navSftpMenu?.classList.toggle("hidden");
    });
    sftpSplitToggleItem?.addEventListener("click", () => {
      navSftpMenu?.classList.add("hidden");
      toggleSftpSideSplit();
    });
    sftpSplitClose?.addEventListener("click", () => {
      toggleSftpSideSplit(false);
    });
    window.addEventListener("click", (e) => {
      if (!navSftpMenu?.contains(e.target) && e.target !== navBtnSftp) {
        navSftpMenu?.classList.add("hidden");
      }
    });
    const navBtnSplitToggle = document.getElementById("nav-btn-split-toggle");
    navBtnSplitToggle?.addEventListener("click", () => {
      toggleSftpSideSplit();
    });
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        navSftpMenu?.classList.add("hidden");
      } else if ((e.ctrlKey || e.metaKey) && e.key === "\\") {
        e.preventDefault();
        toggleSftpSideSplit();
      } else if ((e.ctrlKey || e.metaKey) && (e.key === "PageUp" || e.key === "PageDown")) {
        e.preventDefault();
        cycleTab(e.key === "PageDown" ? "next" : "prev");
      }
    });
    const navOpsToggle = document.getElementById("nav-ops-toggle");
    const navOpsMenu = document.getElementById("nav-ops-menu");
    const tabSnippets = document.getElementById("ops-tab-snippets");
    const tabHistory = document.getElementById("ops-tab-history");
    const viewSnippets = document.getElementById("ops-view-snippets");
    const viewHistory = document.getElementById("ops-view-history");
    function switchOpsTab(tab) {
      tabSnippets?.classList.toggle("active", tab === "snippets");
      tabSnippets?.setAttribute("aria-selected", tab === "snippets" ? "true" : "false");
      tabHistory?.classList.toggle("active", tab === "history");
      tabHistory?.setAttribute("aria-selected", tab === "history" ? "true" : "false");
      viewSnippets?.classList.toggle("active", tab === "snippets");
      viewHistory?.classList.toggle("active", tab === "history");
      if (tab === "history") {
        void monCtrl.refreshHistory();
      }
    }
    tabSnippets?.addEventListener("click", (e) => {
      e.stopPropagation();
      switchOpsTab("snippets");
    });
    document.getElementById("snippet-filter")?.addEventListener("input", (e) => {
      quickOpsQuery = e.target.value;
      paintQuickOps();
    });
    tabHistory?.addEventListener("click", (e) => {
      e.stopPropagation();
      switchOpsTab("history");
    });
    navOpsToggle?.addEventListener("click", (e) => {
      e.stopPropagation();
      const open = navOpsMenu?.classList.toggle("hidden") === false;
      navOpsToggle.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) {
        moreWrap?.classList.remove("open");
        moreBtn?.setAttribute("aria-expanded", "false");
        sftpCtrl.setTransferPanelOpen(false);
      }
      if (open && tabHistory?.classList.contains("active")) {
        void monCtrl.refreshHistory();
      }
    });
    const moreBtn = document.getElementById("nav-more");
    const moreWrap = moreBtn?.parentElement;
    moreBtn?.addEventListener("click", (event) => {
      event.stopPropagation();
      const open = moreWrap?.classList.toggle("open") ?? false;
      moreBtn.setAttribute("aria-expanded", open ? "true" : "false");
      if (open) {
        navOpsMenu?.classList.add("hidden");
        navOpsToggle?.setAttribute("aria-expanded", "false");
        sftpCtrl.setTransferPanelOpen(false);
      }
    });
    window.addEventListener("click", (e) => {
      if (navOpsMenu && !navOpsMenu.classList.contains("hidden") && !navOpsMenu.contains(e.target) && e.target !== navOpsToggle) {
        navOpsMenu.classList.add("hidden");
        navOpsToggle?.setAttribute("aria-expanded", "false");
      }
      if (moreWrap?.classList.contains("open") && !moreWrap.contains(e.target)) {
        moreWrap.classList.remove("open");
        moreBtn?.setAttribute("aria-expanded", "false");
      }
    });
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape" && navOpsMenu && !navOpsMenu.classList.contains("hidden")) {
        navOpsMenu.classList.add("hidden");
      }
    });
    if (!window.ipc) {
      document.querySelector(".window-controls")?.classList.add("hidden");
    }
    document.getElementById("win-min")?.addEventListener("click", () => {
      window.ipc?.postMessage("min");
    });
    document.getElementById("win-max")?.addEventListener("click", () => {
      window.ipc?.postMessage("max");
    });
    document.getElementById("win-close")?.addEventListener("click", () => {
      window.ipc?.postMessage("close");
    });
    const globalNav = document.querySelector(".global-nav");
    globalNav?.addEventListener("mousedown", (e) => {
      const mouseEvent = e;
      if (mouseEvent.button !== 0) return;
      const target = mouseEvent.target;
      if (!target) return;
      if (target.closest("button, input, select, textarea, .segmented-control, .ops-menu, .transfer-popover, .transfer-dropdown-wrap, .nav-host-badge, .toggle-chip, .split-controls")) {
        return;
      }
      window.ipc?.postMessage("drag");
    });
    globalNav?.addEventListener("dblclick", (e) => {
      const target = e.target;
      if (!target || target.closest("button, input, select, textarea, .segmented-control, .ops-menu, .transfer-popover, .transfer-dropdown-wrap, .nav-host-badge, .toggle-chip, .split-controls")) {
        return;
      }
      window.ipc?.postMessage("max");
    });
    const sidebar = document.getElementById("sidebar");
    const sideToggleBtn = document.getElementById("sidebar-toggle-btn");
    sideToggleBtn?.addEventListener("click", () => {
      if (!sidebar) return;
      const isCollapsed = sidebar.classList.toggle("collapsed");
      sideToggleBtn.textContent = isCollapsed ? "\u25B6" : "\u25C0";
      sideToggleBtn.title = isCollapsed ? "\u5C55\u5F00\u5DE6\u4FA7\u680F" : "\u6536\u8D77\u5DE6\u4FA7\u680F";
      sideToggleBtn.setAttribute("aria-label", sideToggleBtn.title);
      requestAnimationFrame(() => fitVisibleTabs());
    });
    document.getElementById("nav-host-badge")?.addEventListener("click", () => {
      if (activeId) switchView("terminal");
    });
    let localOpenInFlight = false;
    const handleOpenLocal = async () => {
      if (!claimSingleFlight(localOpenInFlight)) return;
      localOpenInFlight = true;
      try {
        const grid = measureGrid();
        createTermInstance(await webApi.openSession({ kind: "local", cols: grid.cols, rows: grid.rows }));
      } catch (err) {
        showToast(err instanceof Error ? err.message : "\u672C\u673A\u7EC8\u7AEF\u6CA1\u6709\u6253\u5F00", "error");
      } finally {
        localOpenInFlight = false;
      }
    };
    document.getElementById("new-tab-local")?.addEventListener("click", () => void handleOpenLocal());
    document.getElementById("split-single")?.addEventListener("click", () => setSplitMode("single"));
    document.getElementById("split-horizontal")?.addEventListener("click", () => setSplitMode("horizontal"));
    document.getElementById("split-vertical")?.addEventListener("click", () => setSplitMode("vertical"));
    document.getElementById("broadcast-toggle")?.addEventListener("change", () => {
      broadcastChecked.clear();
      if (broadcastOn()) {
        for (const id of seedBroadcastChecks(tabModels())) broadcastChecked.add(id);
      }
      renderTabs();
    });
    document.getElementById("open-tunnels")?.addEventListener("click", () => void monCtrl.openTunnelModal());
    document.getElementById("theme-toggle")?.addEventListener("click", async () => {
      const next = document.documentElement.getAttribute("data-theme") === "light" ? "dark" : "light";
      document.documentElement.setAttribute("data-theme", next);
      syncThemeToggle();
      applyTermTheme();
      await webApi.updateSettings({ theme: next });
      moreWrap?.classList.remove("open");
    });
    document.getElementById("search-toggle")?.addEventListener("click", () => openFind());
    document.getElementById("search-close")?.addEventListener("click", () => closeFind());
    document.getElementById("search-prev")?.addEventListener("click", () => findInActiveTerm(document.getElementById("search-input").value, false));
    document.getElementById("search-next")?.addEventListener("click", () => findInActiveTerm(document.getElementById("search-input").value, true));
    document.getElementById("search-input")?.addEventListener("keydown", (event) => {
      if (event.key !== "Enter") return;
      event.preventDefault();
      findInActiveTerm(event.target.value, !event.shiftKey);
    });
    const setDlg = document.getElementById("settings-dialog");
    const fontCombobox = document.getElementById("font-combobox");
    const fontFamilyInput = document.getElementById("set-font-family");
    const fontComboList = document.getElementById("font-combo-list");
    const fontComboMenu = document.getElementById("font-combo-menu");
    document.getElementById("open-settings")?.addEventListener("click", () => {
      closeFontMenu();
      if (fontFamilyInput) fontFamilyInput.value = fontFamily;
      const sizeInput = document.getElementById("set-font");
      if (sizeInput) sizeInput.value = String(fontSize);
      syncFontClearBtn();
      syncFontPreview();
      setDlg.showModal();
      void loadSystemFonts();
      moreWrap?.classList.remove("open");
    });
    setDlg.addEventListener("cancel", (e) => {
      if (fontMenuOpen) {
        e.preventDefault();
        closeFontMenu();
      }
    });
    setDlg.addEventListener("close", () => {
      closeFontMenu();
    });
    setDlg.addEventListener("mousedown", (e) => {
      if (fontMenuOpen && fontCombobox && !fontCombobox.contains(e.target)) {
        closeFontMenu();
      }
    });
    fontFamilyInput?.addEventListener("click", () => {
      if (!fontMenuOpen) {
        fontQueryActive = false;
        openFontMenu(true);
      }
    });
    fontFamilyInput?.addEventListener("input", () => {
      fontQueryActive = true;
      syncFontClearBtn();
      syncFontPreview();
      if (!fontMenuOpen) {
        openFontMenu(false);
      } else {
        fontActiveIndex = -1;
        renderFontComboList(false);
      }
    });
    fontFamilyInput?.addEventListener("keydown", (e) => {
      if (e.key === "ArrowDown") {
        e.preventDefault();
        if (!fontMenuOpen) {
          fontQueryActive = false;
          openFontMenu(true);
        } else {
          updateFontComboActive(fontActiveIndex + 1, true);
        }
        return;
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        if (!fontMenuOpen) {
          fontQueryActive = false;
          openFontMenu(true);
        } else {
          updateFontComboActive(fontActiveIndex < 0 ? fontVisibleItems.length - 1 : fontActiveIndex - 1, true);
        }
        return;
      }
      if (e.key === "Enter" && fontMenuOpen && fontActiveIndex >= 0 && fontVisibleItems[fontActiveIndex]) {
        e.preventDefault();
        selectFontOption(fontVisibleItems[fontActiveIndex]);
        return;
      }
      if (e.key === "Escape" && fontMenuOpen) {
        e.preventDefault();
        e.stopPropagation();
        closeFontMenu();
      }
    });
    document.getElementById("toggle-font-menu")?.addEventListener("mousedown", (e) => e.preventDefault());
    document.getElementById("toggle-font-menu")?.addEventListener("click", () => {
      if (fontMenuOpen) {
        closeFontMenu();
      } else {
        fontQueryActive = false;
        openFontMenu(true);
        fontFamilyInput?.focus();
      }
    });
    document.getElementById("clear-font-family")?.addEventListener("mousedown", (e) => e.preventDefault());
    document.getElementById("clear-font-family")?.addEventListener("click", () => {
      if (!fontFamilyInput) return;
      fontFamilyInput.value = "";
      fontQueryActive = false;
      syncFontClearBtn();
      syncFontPreview();
      openFontMenu(false);
      fontFamilyInput.focus();
    });
    document.getElementById("reset-font-family")?.addEventListener("click", () => {
      if (!fontFamilyInput) return;
      fontFamilyInput.value = "";
      syncFontClearBtn();
      closeFontMenu();
    });
    fontComboMenu?.querySelectorAll(".font-combo-tab").forEach((tabBtn) => {
      tabBtn.addEventListener("mousedown", (e) => e.preventDefault());
      tabBtn.addEventListener("click", () => {
        const mode = tabBtn.dataset.fontFilter === "mono" ? "mono" : "all";
        fontFilterMode = mode;
        fontComboMenu.querySelectorAll(".font-combo-tab").forEach((btn) => {
          const active = btn.dataset.fontFilter === mode;
          btn.classList.toggle("active", active);
          btn.setAttribute("aria-selected", active ? "true" : "false");
        });
        fontActiveIndex = -1;
        renderFontComboList(!fontQueryActive);
      });
    });
    fontComboList?.addEventListener("mousedown", (e) => {
      if (e.target?.closest(".font-combo-item")) {
        e.preventDefault();
      }
    });
    fontComboList?.addEventListener("mousemove", (e) => {
      const item = e.target?.closest(".font-combo-item");
      if (!item) return;
      const idx = Number(item.dataset.index);
      if (Number.isInteger(idx) && idx !== fontActiveIndex && fontVisibleItems[idx]) {
        updateFontComboActive(idx, true, false);
      }
    });
    fontComboList?.addEventListener("mouseleave", () => {
      syncFontPreview();
    });
    fontComboList?.addEventListener("click", (e) => {
      const item = e.target?.closest(".font-combo-item");
      if (!item) return;
      const idx = Number(item.dataset.index);
      const chosen = fontVisibleItems[idx];
      if (chosen) selectFontOption(chosen);
    });
    document.getElementById("set-font")?.addEventListener("input", () => syncFontPreview());
    document.getElementById("check-update-btn")?.addEventListener("click", () => {
      moreWrap?.classList.remove("open");
      moreBtn?.setAttribute("aria-expanded", "false");
      void updateCtrl.checkManually();
    });
    document.getElementById("cancel-settings")?.addEventListener("click", () => setDlg.close());
    document.getElementById("pick-download-dir")?.addEventListener("click", async () => {
      const dlInput = document.getElementById("set-download-dir");
      try {
        const initial = dlInput?.value.trim() || dlInput?.placeholder || void 0;
        const picked = await webApi.pickLocalDir(initial && !initial.startsWith("\u9ED8\u8BA4") ? initial : void 0);
        if (!picked.cancelled && picked.path && dlInput) {
          dlInput.value = picked.path;
        }
      } catch (err) {
        showToast(err instanceof Error ? err.message : "\u9009\u62E9\u76EE\u5F55\u5931\u8D25", "error");
      }
    });
    document.getElementById("reset-download-dir")?.addEventListener("click", () => {
      const dlInput = document.getElementById("set-download-dir");
      if (dlInput) dlInput.value = "";
    });
    document.getElementById("mcp-policy-btn")?.addEventListener("click", () => void cycleMcpPolicy());
    document.getElementById("settings-form")?.addEventListener("submit", async (e) => {
      e.preventDefault();
      try {
        const dlInput = document.getElementById("set-download-dir");
        const fontFamilyInput2 = document.getElementById("set-font-family");
        const s = await webApi.updateSettings({
          theme: document.getElementById("set-theme").value,
          fontSize: Number(document.getElementById("set-font").value),
          fontFamily: fontFamilyInput2 ? fontFamilyInput2.value.trim() : "",
          monitorIntervalMs: Number(document.getElementById("set-interval").value),
          showHiddenFiles: document.getElementById("set-hidden").checked,
          downloadDir: dlInput ? dlInput.value.trim() : "",
          mcpPolicy: document.getElementById("set-mcp-policy").value,
          mcpBlockDangerous: document.getElementById("set-mcp-block-dangerous").checked
        });
        fontSize = s.fontSize;
        fontFamily = s.fontFamily || "";
        document.documentElement.setAttribute("data-theme", s.theme);
        syncThemeToggle();
        applyTermTheme();
        sftpCtrl.setShowHidden(s.showHiddenFiles);
        const effDir = s.effectiveDownloadDir || s.downloadDir || "";
        sftpCtrl.setDownloadDir(effDir);
        if (dlInput) {
          dlInput.value = s.downloadDir || "";
          dlInput.placeholder = effDir || "\u9ED8\u8BA4\u4F7F\u7528\u7CFB\u7EDF\u4E0B\u8F7D\u76EE\u5F55 (Downloads)";
        }
        if (fontFamilyInput2) fontFamilyInput2.value = fontFamily;
        syncFontClearBtn();
        syncFontPreview();
        currentMcpPolicy = normalizeMcpPolicy(s.mcpPolicy);
        renderMcpPolicyPill(currentMcpPolicy);
        const resolvedFont = currentTermFont();
        for (const tab of tabs.values()) {
          tab.term.options.fontSize = fontSize;
          tab.term.options.fontFamily = resolvedFont;
          tab.lastResize = null;
        }
        fitVisibleTabs();
        setDlg.close();
        showToast("\u5DE5\u4F5C\u53F0\u8BBE\u7F6E\u5DF2\u5E94\u7528");
      } catch (err) {
        showToast(err instanceof Error ? err.message : "\u8BBE\u7F6E\u6CA1\u6709\u4FDD\u5B58", "error");
      }
    });
    document.getElementById("ctx-copy")?.addEventListener("click", () => {
      document.getElementById("terminal-context-menu")?.classList.add("hidden");
      if (!activeId) return;
      const tab = tabs.get(activeId);
      if (tab && tab.term.hasSelection()) {
        const sel = tab.term.getSelection();
        void copyText(sel, `\u5DF2\u590D\u5236 ${sel.length} \u5B57\u7B26`);
      }
    });
    document.getElementById("ctx-paste")?.addEventListener("click", () => {
      document.getElementById("terminal-context-menu")?.classList.add("hidden");
      if (activeId) void handleTerminalPaste(activeId);
    });
    document.getElementById("ctx-copy-all")?.addEventListener("click", () => {
      document.getElementById("terminal-context-menu")?.classList.add("hidden");
      if (!activeId) return;
      const tab = tabs.get(activeId);
      if (!tab) return;
      const buf = tab.term.buffer.active;
      let text = "";
      for (let i = 0; i < buf.length; i++) {
        const line = buf.getLine(i);
        if (line) text += line.translateToString(true) + "\n";
      }
      void copyText(text.trimEnd(), "\u5DF2\u590D\u5236\u5F53\u524D\u7EC8\u7AEF\u5168\u90E8\u5185\u5BB9");
    });
    document.getElementById("ctx-clear")?.addEventListener("click", () => {
      document.getElementById("terminal-context-menu")?.classList.add("hidden");
      sendInput(clearScreenInput());
    });
    document.getElementById("ctx-search")?.addEventListener("click", () => {
      document.getElementById("terminal-context-menu")?.classList.add("hidden");
      openFind();
    });
    document.getElementById("ctx-select-all")?.addEventListener("click", () => {
      document.getElementById("terminal-context-menu")?.classList.add("hidden");
      if (!activeId) return;
      tabs.get(activeId)?.term.selectAll();
    });
    window.addEventListener("click", (e) => {
      const menu = document.getElementById("terminal-context-menu");
      if (menu && !menu.classList.contains("hidden") && !menu.contains(e.target)) {
        menu.classList.add("hidden");
      }
    });
    window.addEventListener("keydown", (e) => {
      if (e.key !== "Escape") return;
      const el = document.activeElement;
      if (el?.closest("dialog")) return;
      document.getElementById("terminal-context-menu")?.classList.add("hidden");
      if (el?.closest("#search-bar")) {
        e.preventDefault();
        closeFind();
      }
    });
  }
  window.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "f") return;
    const el = document.activeElement;
    if (!el || el.closest("dialog")) return;
    if (!el.closest("#search-bar, #terminal-stage, .xterm")) return;
    e.preventDefault();
    openFind();
  });
  window.addEventListener("resize", () => {
    if (isTerminalViewActive()) fitVisibleTabs();
  });
  var stage = document.getElementById("terminal-stage");
  if (stage && "ResizeObserver" in window) {
    const observer = new ResizeObserver(() => {
      if (isTerminalViewActive()) fitVisibleTabs();
    });
    observer.observe(stage);
  }
  void document.fonts?.ready.then(() => {
    if (isTerminalViewActive()) fitVisibleTabs();
  });
  var currentMcpPolicy = "full";
  var mcpPolicyBusy = false;
  function normalizeMcpPolicy(value) {
    if (value === "readonly" || value === "paused") return value;
    return "full";
  }
  function renderMcpPolicyPill(policy, loading = false) {
    const btn = document.getElementById("mcp-policy-btn");
    const label = document.getElementById("mcp-policy-label");
    if (!btn || !label) return;
    btn.classList.remove("policy-full", "policy-readonly", "policy-paused");
    btn.classList.add(`policy-${policy}`);
    btn.disabled = loading;
    if (loading) {
      label.textContent = "AI: \u5207\u6362\u4E2D\u2026";
      return;
    }
    const meta = {
      full: { text: "AI: \u5B8C\u6574", title: "AI MCP \u5B8C\u6574\u6258\u7BA1\u6A21\u5F0F\uFF08\u70B9\u51FB\u5207\u6362\u81F3\u53EA\u8BFB\u4FDD\u62A4\uFF09" },
      readonly: { text: "AI: \u53EA\u8BFB", title: "AI MCP \u53EA\u8BFB\u4FDD\u62A4\u6A21\u5F0F\uFF08\u62E6\u622A\u6267\u884C\u4E0E\u5199\u5165\uFF1B\u70B9\u51FB\u5207\u6362\u81F3\u6025\u505C\u6682\u505C\uFF09" },
      paused: { text: "AI: \u5DF2\u6682\u505C", title: "AI MCP \u5DF2\u6025\u505C\u6682\u505C\uFF08\u62E6\u622A\u5168\u90E8\u8FDC\u7AEF\u64CD\u4F5C\uFF1B\u70B9\u51FB\u6062\u590D\u5B8C\u6574\u6A21\u5F0F\uFF09" }
    };
    label.textContent = meta[policy].text;
    btn.title = meta[policy].title;
  }
  async function cycleMcpPolicy() {
    if (mcpPolicyBusy) return;
    const next = currentMcpPolicy === "full" ? "readonly" : currentMcpPolicy === "readonly" ? "paused" : "full";
    mcpPolicyBusy = true;
    renderMcpPolicyPill(currentMcpPolicy, true);
    try {
      const saved = await webApi.updateSettings({ mcpPolicy: next });
      currentMcpPolicy = normalizeMcpPolicy(saved.mcpPolicy);
      const select = document.getElementById("set-mcp-policy");
      if (select) select.value = currentMcpPolicy;
      const notice = {
        full: "MCP \u5DF2\u6062\u590D\u300C\u5B8C\u6574\u6258\u7BA1\u300D\u6A21\u5F0F",
        readonly: "MCP \u5DF2\u5207\u6362\u300C\u53EA\u8BFB\u4FDD\u62A4\u300D\u6A21\u5F0F\uFF08\u4EC5\u653E\u884C\u67E5\u770B\u3001\u641C\u7D22\u4E0E\u4E0B\u8F7D\uFF09",
        paused: "MCP \u5DF2\u300C\u6025\u505C\u6682\u505C\u300D\uFF0C\u6240\u6709\u8FDC\u7AEF\u64CD\u4F5C\u5747\u5DF2\u62E6\u622A"
      };
      showToast(notice[currentMcpPolicy]);
    } catch (err) {
      showToast(err instanceof Error ? err.message : "\u5207\u6362 MCP \u7B56\u7565\u5931\u8D25", "error");
    } finally {
      mcpPolicyBusy = false;
      renderMcpPolicyPill(currentMcpPolicy, false);
    }
  }
  async function applySettings() {
    const s = await webApi.getSettings();
    fontSize = s.fontSize;
    fontFamily = s.fontFamily || "";
    document.documentElement.setAttribute("data-theme", s.theme);
    syncThemeToggle();
    applyTermTheme();
    sftpCtrl.setShowHidden(s.showHiddenFiles);
    const effDir = s.effectiveDownloadDir || s.downloadDir || "";
    sftpCtrl.setDownloadDir(effDir);
    currentMcpPolicy = normalizeMcpPolicy(s.mcpPolicy);
    renderMcpPolicyPill(currentMcpPolicy);
    const theme = document.getElementById("set-theme");
    const font = document.getElementById("set-font");
    const fontFamilyInput = document.getElementById("set-font-family");
    const interval = document.getElementById("set-interval");
    const hidden = document.getElementById("set-hidden");
    const dlInput = document.getElementById("set-download-dir");
    const policySel = document.getElementById("set-mcp-policy");
    const dangerChk = document.getElementById("set-mcp-block-dangerous");
    if (theme) theme.value = s.theme;
    if (font) font.value = String(s.fontSize);
    if (fontFamilyInput) fontFamilyInput.value = fontFamily;
    syncFontPreview();
    if (interval) interval.value = String(s.monitorIntervalMs);
    if (hidden) hidden.checked = s.showHiddenFiles;
    if (dlInput) {
      dlInput.value = s.downloadDir || "";
      dlInput.placeholder = effDir || "\u9ED8\u8BA4\u4F7F\u7528\u7CFB\u7EDF\u4E0B\u8F7D\u76EE\u5F55 (Downloads)";
    }
    if (policySel) policySel.value = currentMcpPolicy;
    if (dangerChk) dangerChk.checked = s.mcpBlockDangerous !== false;
    const resolvedFont = currentTermFont();
    for (const tab of tabs.values()) {
      tab.term.options.fontSize = fontSize;
      tab.term.options.fontFamily = resolvedFont;
    }
    for (const tab of tabs.values()) tab.lastResize = null;
    fitVisibleTabs();
  }
  function mcpConfigs(url, token) {
    const cursor = {
      mcpServers: {
        tianshell: {
          url,
          headers: { Authorization: `Bearer ${token}` }
        }
      }
    };
    const claude = {
      mcpServers: {
        tianshell: {
          type: "http",
          url,
          headers: { Authorization: `Bearer ${token}` }
        }
      }
    };
    const esc = (s) => s.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
    const codex = `[mcp_servers.tianshell]
url = "${esc(url)}"
http_headers = { Authorization = "Bearer ${esc(token)}" }
`;
    return { cursor: JSON.stringify(cursor, null, 2), claude: JSON.stringify(claude, null, 2), codex };
  }
  async function copyText(text, ok) {
    try {
      await navigator.clipboard.writeText(text);
      showToast(ok);
    } catch {
      showToast("\u590D\u5236\u5931\u8D25\uFF0C\u8BF7\u5728\u5BF9\u8BDD\u6846\u91CC\u624B\u52A8\u9009\u62E9", "error");
    }
  }
  function renderMcpSyncResults(items) {
    const box = document.getElementById("mcp-sync-results");
    if (!box) return;
    box.textContent = "";
    box.classList.remove("hidden");
    if (!items.length) {
      const empty = document.createElement("div");
      empty.className = "mcp-sync-path";
      empty.textContent = "\u672A\u5728\u672C\u673A\u68C0\u6D4B\u5230 ~/.tiancode\u3001~/.cursor\u3001~/.claude \u6216 ~/.codex \u76EE\u5F55\uFF0C\u53EF\u624B\u52A8\u590D\u5236\u4E0B\u65B9\u914D\u7F6E\u3002";
      box.appendChild(empty);
      return;
    }
    const labels = {
      created: "\u5DF2\u521B\u5EFA",
      updated: "\u5DF2\u66F4\u65B0",
      unchanged: "\u5DF2\u662F\u6700\u65B0",
      error: "\u5931\u8D25"
    };
    for (const item of items) {
      const row = document.createElement("div");
      row.className = `mcp-sync-row ${item.action === "error" ? "err" : "ok"}`;
      const left = document.createElement("span");
      left.className = "mcp-sync-path mono";
      left.textContent = `${item.client} \xB7 ${item.path}`;
      left.title = item.path;
      const badge = document.createElement("span");
      badge.className = "mcp-sync-badge";
      badge.textContent = item.action === "error" ? `\u5931\u8D25\uFF1A${item.error || "\u672A\u77E5\u9519\u8BEF"}` : labels[item.action] ?? item.action;
      row.append(left, badge);
      box.appendChild(row);
    }
  }
  async function writeCursorMcp() {
    const btn = document.getElementById("write-cursor-mcp");
    const origLabel = btn?.textContent ?? "\u4E00\u952E\u540C\u6B65\u5168\u90E8\u5DF2\u5B89\u88C5 AI \u5BA2\u6237\u7AEF";
    try {
      const ok = await confirmAction(
        "\u4E00\u952E\u540C\u6B65\u5168\u90E8\u5DF2\u5B89\u88C5\u7684 AI \u5BA2\u6237\u7AEF MCP \u914D\u7F6E\uFF1F",
        "\u5C06\u81EA\u52A8\u68C0\u6D4B\u5E76\u539F\u5B50\u66F4\u65B0\u672C\u673A TianCode\u3001Cursor\u3001Claude Code (~/.claude.json) \u4E0E Codex (~/.codex/config.toml) \u4E2D\u7684 tianshell \u914D\u7F6E\uFF0C\u5176\u4F59\u914D\u7F6E\u4E0E\u6CE8\u91CA\u4FDD\u6301\u539F\u6837\u3002",
        "\u7ACB\u5373\u540C\u6B65"
      );
      if (!ok) return;
      if (btn) {
        btn.disabled = true;
        btn.textContent = "\u540C\u6B65\u4E2D\u2026";
      }
      const { synced } = await webApi.syncAllMcp();
      renderMcpSyncResults(synced);
      if (!synced.length) {
        showToast("\u672A\u68C0\u6D4B\u5230\u5DF2\u5B89\u88C5\u7684 AI \u5BA2\u6237\u7AEF\u76EE\u5F55\uFF0C\u53EF\u624B\u52A8\u590D\u5236\u914D\u7F6E");
        return;
      }
      const failed = synced.filter((s) => s.action === "error");
      const summary = synced.map((s) => `${s.client}: ${s.action === "error" ? "\u5931\u8D25" : s.action === "unchanged" ? "\u6700\u65B0" : "\u5DF2\u540C\u6B65"}`).join("\uFF0C");
      showToast(`\u540C\u6B65\u5B8C\u6210 (${summary})`, failed.length ? "error" : "info");
    } catch (err) {
      showToast(err instanceof Error ? err.message : "\u540C\u6B65 MCP \u914D\u7F6E\u5931\u8D25", "error");
    } finally {
      if (btn) {
        btn.disabled = false;
        btn.textContent = origLabel;
      }
    }
  }
  async function showMcpDialog() {
    const dlg = document.getElementById("mcp-dialog");
    const info = await webApi.mcpInfo();
    const token = resolveClientToken();
    const configs = mcpConfigs(info.url, token);
    document.getElementById("mcp-url").value = info.url;
    document.getElementById("mcp-token").value = token;
    document.getElementById("mcp-cursor").value = configs.cursor;
    document.getElementById("mcp-claude").value = configs.claude;
    const codexEl = document.getElementById("mcp-codex");
    if (codexEl) codexEl.value = configs.codex;
    document.getElementById("mcp-sync-results")?.classList.add("hidden");
    const status = document.getElementById("mcp-status");
    if (status) status.textContent = info.url.replace(/^https?:\/\//, "");
    dlg.showModal();
  }
  async function boot() {
    bindGlobalUi();
    switchView("terminal");
    syncThemeToggle();
    updateSessionContext();
    document.getElementById("open-mcp")?.addEventListener("click", () => void showMcpDialog().catch((err) => {
      showToast(err instanceof Error ? err.message : "\u8BFB\u4E0D\u5230 MCP \u5730\u5740");
    }));
    document.getElementById("close-mcp")?.addEventListener("click", () => {
      document.getElementById("mcp-dialog").close();
    });
    document.getElementById("mcp-token-toggle")?.addEventListener("click", () => {
      const input = document.getElementById("mcp-token");
      const hidden = input.type === "password";
      input.type = hidden ? "text" : "password";
      const btn = document.getElementById("mcp-token-toggle");
      if (btn) btn.textContent = hidden ? "\u9690\u85CF" : "\u663E\u793A";
    });
    document.getElementById("mcp-token-copy")?.addEventListener("click", () => {
      void copyText(document.getElementById("mcp-token").value, "\u5DF2\u590D\u5236\u4EE4\u724C");
    });
    document.getElementById("copy-cursor")?.addEventListener("click", () => {
      void copyText(document.getElementById("mcp-cursor").value, "\u5DF2\u590D\u5236 Cursor \u914D\u7F6E");
    });
    document.getElementById("write-cursor-mcp")?.addEventListener("click", () => {
      void writeCursorMcp();
    });
    document.getElementById("copy-claude")?.addEventListener("click", () => {
      void copyText(document.getElementById("mcp-claude").value, "\u5DF2\u590D\u5236 Claude Code \u914D\u7F6E");
    });
    document.getElementById("copy-codex")?.addEventListener("click", () => {
      void copyText(document.getElementById("mcp-codex").value, "\u5DF2\u590D\u5236 Codex TOML \u914D\u7F6E");
    });
    try {
      const info = await webApi.mcpInfo();
      const status = document.getElementById("mcp-status");
      if (status) status.textContent = info.url.replace(/^https?:\/\//, "");
    } catch {
      const status = document.getElementById("mcp-status");
      if (status) status.textContent = "MCP \u5730\u5740\u6682\u65F6\u8BFB\u4E0D\u5230";
    }
    await refreshLive("disk");
    void renderQuickOpsBar();
    updateCtrl.scheduleStartupCheck();
  }
  void boot();
})();
