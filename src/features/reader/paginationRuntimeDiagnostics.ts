export const PAGINATION_RUNTIME_DIAGNOSTICS_SCRIPT = String.raw`;(function () {
  var globalKey = '__linguaPaginationRuntimeDiagnostics';
  var activeRendition = typeof rendition === 'undefined' ? null : rendition;
  var nativeBridge = window.ReactNativeWebView;
  if (!activeRendition || !nativeBridge || window[globalKey]) return true;
  var renditionRef = activeRendition;

  var diagnostic = {
    installed: true,
    lastRenderedHref: null,
    sequence: 0
  };
  window[globalKey] = diagnostic;

  function unavailable() {
    return 'unavailable';
  }

  function readNumber(target, key) {
    return target && typeof target[key] === 'number' ? target[key] : unavailable();
  }

  function rect(target) {
    if (!target || typeof target.getBoundingClientRect !== 'function') return null;
    var value = target.getBoundingClientRect();
    return {
      x: value.x,
      y: value.y,
      left: value.left,
      top: value.top,
      right: value.right,
      bottom: value.bottom,
      width: value.width,
      height: value.height
    };
  }

  function intersects(first, second) {
    return Boolean(first && second
      && first.right > second.left
      && first.left < second.right
      && first.bottom > second.top
      && first.top < second.bottom);
  }

  function toScreenRect(innerRect, frameRect) {
    if (!innerRect || !frameRect) return null;
    return {
      left: frameRect.left + innerRect.left,
      top: frameRect.top + innerRect.top,
      right: frameRect.left + innerRect.right,
      bottom: frameRect.top + innerRect.bottom,
      width: innerRect.width,
      height: innerRect.height
    };
  }

  function visualContext(element, frameRect, viewportRect, elementRect) {
    var visibleByStyle = true;
    var extendsBeyondAncestorClip = false;
    var ancestorClipRect = {
      left: -Infinity,
      top: -Infinity,
      right: Infinity,
      bottom: Infinity
    };
    var ancestorStyles = [];
    var screenRect = toScreenRect(elementRect, frameRect);
    var ancestor = element;
    while (ancestor) {
      var style = ancestor.ownerDocument.defaultView.getComputedStyle(ancestor);
      var ancestorRect = rect(ancestor);
      var ancestorScreenRect = toScreenRect(ancestorRect, frameRect);
      if (style.display === 'none'
        || style.visibility === 'hidden'
        || style.visibility === 'collapse'
        || Number(style.opacity) <= 0) {
        visibleByStyle = false;
      }
      if (ancestor !== element && screenRect && ancestorScreenRect) {
        if (style.overflowX !== 'visible') {
          ancestorClipRect.left = Math.max(ancestorClipRect.left, ancestorScreenRect.left);
          ancestorClipRect.right = Math.min(ancestorClipRect.right, ancestorScreenRect.right);
        }
        if (style.overflowY !== 'visible') {
          ancestorClipRect.top = Math.max(ancestorClipRect.top, ancestorScreenRect.top);
          ancestorClipRect.bottom = Math.min(ancestorClipRect.bottom, ancestorScreenRect.bottom);
        }
      }
      ancestorStyles.push({
        tagName: ancestor.tagName,
        id: ancestor.id || '',
        display: style.display,
        visibility: style.visibility,
        opacity: style.opacity,
        overflow: style.overflow,
        overflowX: style.overflowX,
        overflowY: style.overflowY,
        rect: ancestorRect
      });
      ancestor = ancestor.parentElement;
    }
    if (screenRect) {
      extendsBeyondAncestorClip = screenRect.left < ancestorClipRect.left
        || screenRect.right > ancestorClipRect.right
        || screenRect.top < ancestorClipRect.top
        || screenRect.bottom > ancestorClipRect.bottom;
    }
    return {
      visibleByStyle: visibleByStyle,
      clippedByAncestor: extendsBeyondAncestorClip,
      visibleAfterAncestorClipping: intersects(screenRect, ancestorClipRect),
      intersectsWebView: intersects(screenRect, viewportRect),
      ancestorStyles: ancestorStyles
    };
  }

  function currentLocation(eventLocation) {
    if (eventLocation && eventLocation.start) return eventLocation;
    return renditionRef.location && renditionRef.location.start ? renditionRef.location : null;
  }

  function currentContents(href) {
    var contents = typeof renditionRef.getContents === 'function' ? renditionRef.getContents() : [];
    for (var index = contents.length - 1; index >= 0; index -= 1) {
      var item = contents[index];
      if (!href || (item.section && item.section.href === href)) return item;
    }
    return contents.length ? contents[contents.length - 1] : null;
  }

  function currentFrame(contents) {
    return contents && contents.window ? contents.window.frameElement : null;
  }

  function layoutMetrics() {
    var manager = renditionRef.manager;
    var layout = renditionRef._layout || (manager && manager.layout);
    if (!layout) return unavailable();
    return {
      source: renditionRef._layout ? 'rendition._layout' : 'manager.layout',
      width: readNumber(layout, 'width'),
      height: readNumber(layout, 'height'),
      delta: readNumber(layout, 'delta'),
      columnWidth: readNumber(layout, 'columnWidth'),
      gap: readNumber(layout, 'gap'),
      divisor: readNumber(layout, 'divisor'),
      pageWidth: readNumber(layout, 'pageWidth'),
      spreadWidth: readNumber(layout, 'spreadWidth')
    };
  }

  function layoutFlow() {
    var manager = renditionRef.manager;
    var layout = renditionRef._layout || (manager && manager.layout);
    if (layout && typeof layout.flow === 'function') return layout.flow();
    return layout && typeof layout._flow === 'string' ? layout._flow : unavailable();
  }

  function managerMetrics() {
    var manager = renditionRef.manager;
    var container = manager && manager.container;
    return {
      type: manager && manager.name
        ? manager.name
        : (manager && manager.constructor ? manager.constructor.name : unavailable()),
      constructorName: manager && manager.constructor ? manager.constructor.name : unavailable(),
      scrollLeft: readNumber(manager, 'scrollLeft'),
      scrollTop: readNumber(manager, 'scrollTop'),
      container: container ? {
        scrollWidth: readNumber(container, 'scrollWidth'),
        clientWidth: readNumber(container, 'clientWidth'),
        scrollLeft: readNumber(container, 'scrollLeft'),
        scrollHeight: readNumber(container, 'scrollHeight'),
        clientHeight: readNumber(container, 'clientHeight'),
        scrollTop: readNumber(container, 'scrollTop'),
        rect: rect(container)
      } : unavailable()
    };
  }

  function baseSnapshot(stage, eventLocation, phase) {
    var location = currentLocation(eventLocation);
    var href = location && location.start ? location.start.href : null;
    var contents = currentContents(href);
    var frame = currentFrame(contents);
    var frameRect = rect(frame);
    var manager = renditionRef.manager;
    var containerRect = rect(manager && manager.container);
    return {
      type: 'lingua.paginationRuntimeDiagnostic',
      stage: stage,
      phase: phase || null,
      sequence: ++diagnostic.sequence,
      timestamp: window.performance && typeof window.performance.now === 'function'
        ? window.performance.now()
        : unavailable(),
      wallClockTimestamp: Date.now(),
      href: href,
      cfi: location && location.start ? location.start.cfi : null,
      chapterPage: location && location.start && location.start.displayed
        ? location.start.displayed.page
        : null,
      chapterTotalPages: location && location.start && location.start.displayed
        ? location.start.displayed.total
        : null,
      flow: layoutFlow(),
      renditionLayoutProperty: typeof renditionRef.layout === 'object'
        ? 'available'
        : 'unavailable: epub.js 1.4.9 exposes layout() as a method; object read from _layout/manager.layout',
      layout: layoutMetrics(),
      manager: managerMetrics(),
      scrollLeft: manager && manager.container
        ? readNumber(manager.container, 'scrollLeft')
        : unavailable(),
      iframeWidth: frameRect ? frameRect.width : unavailable(),
      iframeRect: frameRect,
      iframeClientWidth: readNumber(frame, 'clientWidth'),
      iframeClientHeight: readNumber(frame, 'clientHeight'),
      iframeScrollWidth: readNumber(frame, 'scrollWidth'),
      iframeScrollHeight: readNumber(frame, 'scrollHeight'),
      webViewViewport: {
        width: readNumber(window, 'innerWidth'),
        height: readNumber(window, 'innerHeight'),
        scrollX: readNumber(window, 'scrollX'),
        scrollY: readNumber(window, 'scrollY')
      },
      iframeViewport: contents && contents.window ? {
        width: readNumber(contents.window, 'innerWidth'),
        height: readNumber(contents.window, 'innerHeight'),
        scrollX: readNumber(contents.window, 'scrollX'),
        scrollY: readNumber(contents.window, 'scrollY')
      } : unavailable(),
      frameParentRect: frame && frame.parentElement ? rect(frame.parentElement) : null,
      managerContainerRect: containerRect
    };
  }

  function shouldCapture(snapshot) {
    if (!snapshot.href) return false;
    var href = snapshot.href.toLowerCase();
    if (href.indexOf('imprint.xhtml') >= 0) {
      return snapshot.chapterPage === null
        || snapshot.chapterPage === undefined
        || (snapshot.chapterPage >= 54 && snapshot.chapterPage <= 62);
    }
    if (href.indexOf('the-adventure-of-the-western-star.xhtml') >= 0) {
      return snapshot.chapterPage === null
        || snapshot.chapterPage === undefined
        || snapshot.chapterPage <= 2;
    }
    return false;
  }

  function push(snapshot) {
    nativeBridge.postMessage(JSON.stringify(snapshot));
  }

  function emitEvent(stage, eventLocation, phase, extra) {
    var snapshot = baseSnapshot(stage, eventLocation, phase);
    if (extra) {
      Object.keys(extra).forEach(function (key) {
        snapshot[key] = extra[key];
      });
    }
    push(snapshot);
  }

  function styleMetrics(element, computed) {
    var style = computed;
    if (!style || !element.ownerDocument || !element.ownerDocument.defaultView) {
      style = element.ownerDocument.defaultView.getComputedStyle(element);
    }
    return {
      width: style.width,
      height: style.height,
      display: style.display,
      visibility: style.visibility,
      opacity: style.opacity,
      overflow: style.overflow,
      overflowX: style.overflowX,
      overflowY: style.overflowY,
      position: style.position,
      transform: style.transform,
      margin: style.margin,
      padding: style.padding,
      font: style.font
    };
  }

  function detailedStyleMetrics(style) {
    return {
      position: style.position,
      display: style.display,
      visibility: style.visibility,
      opacity: style.opacity,
      transform: style.transform,
      transformOrigin: style.transformOrigin,
      translate: style.getPropertyValue('translate'),
      rotate: style.getPropertyValue('rotate'),
      scale: style.getPropertyValue('scale'),
      left: style.left,
      right: style.right,
      top: style.top,
      bottom: style.bottom,
      margin: style.margin,
      padding: style.padding,
      width: style.width,
      minWidth: style.minWidth,
      maxWidth: style.maxWidth,
      height: style.height,
      minHeight: style.minHeight,
      maxHeight: style.maxHeight,
      writingMode: style.writingMode,
      direction: style.direction,
      float: style.cssFloat,
      clear: style.clear,
      columnCount: style.columnCount,
      columnWidth: style.columnWidth,
      columnGap: style.columnGap,
      columnFill: style.columnFill,
      columnSpan: style.columnSpan,
      breakBefore: style.breakBefore,
      breakAfter: style.breakAfter,
      breakInside: style.breakInside,
      overflow: style.overflow,
      overflowX: style.overflowX,
      overflowY: style.overflowY,
      contain: style.contain,
      clipPath: style.clipPath,
      zoom: style.zoom
    };
  }

  function cssError(error) {
    return {
      name: error && error.name ? error.name : 'Error',
      message: error && error.message ? error.message : String(error)
    };
  }

  function inlineStyleMetrics(element) {
    var style = element.style;
    var declarations = [];
    if (style) {
      for (var index = 0; index < style.length; index += 1) {
        var property = style.item(index);
        declarations.push({
          property: property,
          value: style.getPropertyValue(property),
          priority: style.getPropertyPriority(property)
        });
      }
    }
    return {
      attribute: element.getAttribute('style'),
      cssText: style ? style.cssText : unavailable(),
      length: style ? style.length : unavailable(),
      declarations: declarations,
      declarationsJson: JSON.stringify(declarations)
    };
  }

  function conditionMetrics(type, text, view) {
    var matches = unavailable();
    var error = null;
    try {
      if (type === 'media' && view && typeof view.matchMedia === 'function') {
        matches = view.matchMedia(text).matches;
      } else if (type === 'supports' && view && view.CSS
        && typeof view.CSS.supports === 'function') {
        matches = view.CSS.supports(text);
      }
    } catch (conditionError) {
      error = cssError(conditionError);
    }
    return {
      type: type,
      condition: text,
      matches: matches,
      error: error
    };
  }

  function conditionsActive(conditions, disabled, mediaMatches) {
    if (disabled === true || mediaMatches === false
      || conditions.some(function (condition) {
        return condition.matches === false;
      })) return false;
    if (disabled !== false || mediaMatches !== true
      || conditions.some(function (condition) {
        return condition.matches !== true;
      })) return unavailable();
    return true;
  }

  function cssDeclarations(style) {
    var declarations = [];
    for (var index = 0; index < style.length; index += 1) {
      var property = style.item(index);
      declarations.push({
        property: property,
        value: style.getPropertyValue(property),
        priority: style.getPropertyPriority(property)
      });
    }
    return declarations;
  }

  function matchedCSSRules(document, targets) {
    var view = document.defaultView;
    var styleSheets = [];
    var matchedByTarget = targets.map(function () { return []; });
    var ruleAccessErrors = [];

    function scanStyleSheet(sheet, sheetIndex, importPath, inheritedConditions, stack) {
      if (stack.indexOf(sheet) >= 0) {
        ruleAccessErrors.push({
          stylesheetIndex: sheetIndex,
          stylesheetHref: sheet.href || null,
          importPath: importPath,
          error: { name: 'ImportCycle', message: 'Stylesheet import cycle detected' }
        });
        return;
      }
      var nextStack = stack.concat([sheet]);
      var href = null;
      var disabled = unavailable();
      var media = unavailable();
      var sheetError = null;
      try {
        href = sheet.href || null;
        disabled = Boolean(sheet.disabled);
        media = sheet.media ? sheet.media.mediaText : '';
      } catch (error) {
        sheetError = cssError(error);
      }

      var sheetConditions = inheritedConditions.slice();
      var mediaMatches = true;
      if (media) {
        var mediaCondition = conditionMetrics('media', media, view);
        sheetConditions.push(mediaCondition);
        mediaMatches = mediaCondition.matches;
      }

      var sheetRecord = {
        href: href,
        disabled: disabled,
        media: media,
        stylesheetIndex: sheetIndex,
        importPath: importPath,
        enabledForDocument: disabled === false && mediaMatches !== false,
        cssRulesAccessible: false,
        ruleCount: unavailable(),
        error: sheetError
      };
      styleSheets.push(sheetRecord);

      var rules;
      try {
        rules = sheet.cssRules;
        sheetRecord.cssRulesAccessible = true;
        sheetRecord.ruleCount = rules.length;
      } catch (error) {
        sheetRecord.error = cssError(error);
        ruleAccessErrors.push({
          stylesheetIndex: sheetIndex,
          stylesheetHref: href,
          importPath: importPath,
          error: cssError(error)
        });
        return;
      }

      function scanRules(ruleList, parentPath, conditions) {
        for (var ruleIndex = 0; ruleIndex < ruleList.length; ruleIndex += 1) {
          var rule = ruleList[ruleIndex];
          var rulePath = parentPath.concat([ruleIndex]);
          var ruleType = rule && typeof rule.type === 'number' ? rule.type : null;
          var ruleName = rule && rule.constructor && rule.constructor.name
            ? rule.constructor.name
            : 'CSSRule';
          var nestedConditions = conditions;

          if (rule && rule.type === 4) {
            var mediaText = rule.conditionText
              || (rule.media ? rule.media.mediaText : '');
            nestedConditions = conditions.concat([
              conditionMetrics('media', mediaText, view)
            ]);
          } else if (rule && rule.type === 12) {
            nestedConditions = conditions.concat([
              conditionMetrics('supports', rule.conditionText || '', view)
            ]);
          }

          if (rule && typeof rule.selectorText === 'string') {
            for (var targetIndex = 0; targetIndex < targets.length; targetIndex += 1) {
              var isMatch = false;
              var matchError = null;
              try {
                isMatch = targets[targetIndex].element.matches(rule.selectorText);
              } catch (error) {
                matchError = cssError(error);
              }
              if (!isMatch && !matchError) continue;
              matchedByTarget[targetIndex].push({
                selectorText: rule.selectorText,
                cssText: rule.cssText,
                declarations: rule.style ? cssDeclarations(rule.style) : [],
                stylesheetHref: href,
                stylesheetIndex: sheetIndex,
                importPath: importPath,
                rulePath: rulePath,
                ruleType: ruleType,
                ruleTypeName: ruleName,
                conditions: nestedConditions.map(function (condition) {
                  return condition;
                }),
                conditionActive: conditionsActive(nestedConditions, disabled, mediaMatches),
                matchError: matchError
              });
            }
          }

          if (rule && rule.type === 3) {
            var importMedia = rule.media ? rule.media.mediaText : '';
            var importConditions = nestedConditions;
            if (importMedia) {
              importConditions = nestedConditions.concat([
                conditionMetrics('media', importMedia, view)
              ]);
            }
            var nextImportPath = importPath.concat([{
                rulePath: rulePath,
                href: rule.href || null,
                media: importMedia
              }]);
            if (rule.styleSheet) {
                try {
                  scanStyleSheet(
                    rule.styleSheet,
                    sheetIndex,
                    nextImportPath,
                    importConditions,
                    nextStack
                  );
                } catch (error) {
                  ruleAccessErrors.push({
                    stylesheetIndex: sheetIndex,
                    stylesheetHref: href,
                    importPath: nextImportPath,
                    rulePath: rulePath,
                    error: cssError(error)
                  });
                }
            } else {
              ruleAccessErrors.push({
                stylesheetIndex: sheetIndex,
                stylesheetHref: href,
                importPath: nextImportPath,
                rulePath: rulePath,
                error: {
                  name: 'ImportedStylesheetUnavailable',
                  message: 'CSSImportRule.styleSheet is unavailable'
                }
              });
            }
          }

          var nestedRules;
          try {
            nestedRules = rule && rule.cssRules;
          } catch (error) {
            ruleAccessErrors.push({
              stylesheetIndex: sheetIndex,
              stylesheetHref: href,
              importPath: importPath,
              rulePath: rulePath,
              error: cssError(error)
            });
            nestedRules = null;
          }
          if (nestedRules && nestedRules.length) {
            scanRules(nestedRules, rulePath, nestedConditions);
          }
        }
      }

      scanRules(rules, [], sheetConditions);
    }

    var documentStyleSheets;
    try {
      documentStyleSheets = document.styleSheets;
      for (var sheetIndex = 0; sheetIndex < documentStyleSheets.length; sheetIndex += 1) {
        try {
          scanStyleSheet(documentStyleSheets[sheetIndex], sheetIndex, [], [], []);
        } catch (error) {
          ruleAccessErrors.push({
            stylesheetIndex: sheetIndex,
            stylesheetHref: null,
            importPath: [],
            error: cssError(error)
          });
        }
      }
    } catch (error) {
      ruleAccessErrors.push({
        stylesheetIndex: null,
        stylesheetHref: null,
        importPath: [],
        error: cssError(error)
      });
    }

    var targetResults = targets.map(function (target, index) {
        return {
          depth: target.depth,
          tagName: target.element.tagName,
          id: target.element.id || '',
          className: typeof target.element.className === 'string'
            ? target.element.className
            : (target.element.getAttribute('class') || ''),
          matchedRules: matchedByTarget[index]
        };
      });
    var matchedRuleCount = matchedByTarget.reduce(function (total, rules) {
      return total + rules.length;
    }, 0);
    return {
      stylesheetCount: styleSheets.length,
      targetCount: targetResults.length,
      matchedRuleCount: matchedRuleCount,
      ruleAccessErrorCount: ruleAccessErrors.length,
      styleSheetsJson: JSON.stringify(styleSheets),
      targetsJson: JSON.stringify(targetResults),
      ruleAccessErrorsJson: JSON.stringify(ruleAccessErrors)
    };
  }

  function headingGeometry(document, frameRect, viewportRect, managerRect) {
    if (!document || !document.body) return unavailable();
    var headings = document.body.querySelectorAll('h1, h2, h3, h4, h5, h6');
    var heading = null;
    for (var index = 0; index < headings.length; index += 1) {
      if ((headings[index].innerText || headings[index].textContent || '').trim() === 'Imprint') {
        heading = headings[index];
        break;
      }
    }
    if (!heading) {
      for (var fallbackIndex = 0; fallbackIndex < headings.length; fallbackIndex += 1) {
        if ((headings[fallbackIndex].innerText || headings[fallbackIndex].textContent || '').trim()) {
          heading = headings[fallbackIndex];
          break;
        }
      }
    }
    if (!heading) return { status: 'no non-empty heading found' };

    var view = document.defaultView;
    var headingRect = rect(heading);
    var offsetParent = heading.offsetParent;
    var style = view.getComputedStyle(heading);
    var ancestors = [];
    var cssTargets = [];
    var ancestor = heading;
    var ancestorDepth = 0;
    while (ancestor) {
      var ancestorStyle = view.getComputedStyle(ancestor);
      var ancestorRect = rect(ancestor);
      var ancestorOffsetParent = ancestor.offsetParent;
      var ancestorScreenRect = toScreenRect(ancestorRect, frameRect);
      var ancestorStyleMetrics = detailedStyleMetrics(ancestorStyle);
      var hasTransform = ancestorStyleMetrics.transform !== 'none'
        || ancestorStyleMetrics.translate !== 'none'
        || ancestorStyleMetrics.rotate !== 'none'
        || ancestorStyleMetrics.scale !== 'none';
      ancestors.push({
        depth: ancestorDepth,
        tagName: ancestor.tagName,
        id: ancestor.id || '',
        className: typeof ancestor.className === 'string'
          ? ancestor.className
          : (ancestor.getAttribute('class') || ''),
        inlineStyle: inlineStyleMetrics(ancestor),
        rect: ancestorRect,
        rectRelativeToManager: ancestorScreenRect && managerRect ? {
          left: ancestorScreenRect.left - managerRect.left,
          top: ancestorScreenRect.top - managerRect.top,
          right: ancestorScreenRect.right - managerRect.left,
          bottom: ancestorScreenRect.bottom - managerRect.top
        } : null,
        rectRelativeToWebView: ancestorScreenRect,
        offsetLeft: readNumber(ancestor, 'offsetLeft'),
        offsetTop: readNumber(ancestor, 'offsetTop'),
        offsetWidth: readNumber(ancestor, 'offsetWidth'),
        offsetHeight: readNumber(ancestor, 'offsetHeight'),
        offsetParent: ancestorOffsetParent ? {
          tagName: ancestorOffsetParent.tagName,
          id: ancestorOffsetParent.id || '',
          className: typeof ancestorOffsetParent.className === 'string'
            ? ancestorOffsetParent.className
            : (ancestorOffsetParent.getAttribute('class') || '')
        } : null,
        computedStyle: ancestorStyleMetrics,
        hasNegativeCoordinate: Boolean(ancestorRect
          && (ancestorRect.left < 0 || ancestorRect.top < 0)),
        hasNonStaticPositionOrTransform: ancestorStyle.position !== 'static'
          || hasTransform,
        clippedByOverflow: ancestorStyle.overflowX !== 'visible'
          || ancestorStyle.overflowY !== 'visible',
        clipsRect: ancestorStyle.clipPath !== 'none'
          || ancestorStyle.getPropertyValue('clip') !== 'auto'
      });
      cssTargets.push({ element: ancestor, depth: ancestorDepth });
      ancestorDepth += 1;
      ancestor = ancestor.parentElement;
    }
    var firstNegativeAncestor = ancestors.find(function (item) {
      return item.hasNegativeCoordinate;
    }) || null;
    var firstPositioningAncestor = ancestors.find(function (item) {
      return item.hasNonStaticPositionOrTransform;
    }) || null;

    var elementClientRects = [];
    var sourceElementRects = heading.getClientRects();
    for (var elementRectIndex = 0; elementRectIndex < sourceElementRects.length; elementRectIndex += 1) {
      elementClientRects.push({
        left: sourceElementRects[elementRectIndex].left,
        top: sourceElementRects[elementRectIndex].top,
        right: sourceElementRects[elementRectIndex].right,
        bottom: sourceElementRects[elementRectIndex].bottom,
        width: sourceElementRects[elementRectIndex].width,
        height: sourceElementRects[elementRectIndex].height
      });
    }

    var textNodeGeometries = [];
    var walker = document.createTreeWalker(heading, NodeFilter.SHOW_TEXT, null, false);
    var textNode;
    while ((textNode = walker.nextNode())) {
      var text = textNode.textContent || '';
      var wholeTextRange = document.createRange();
      wholeTextRange.selectNodeContents(textNode);
      var charRects = [];
      var maxCharacters = Math.min(text.length, 80);
      for (var charIndex = 0; charIndex < maxCharacters; charIndex += 1) {
        var charRange = document.createRange();
        charRange.setStart(textNode, charIndex);
        charRange.setEnd(textNode, charIndex + 1);
        var charRect = rect(charRange);
        charRects.push({
          index: charIndex,
          character: text.charAt(charIndex),
          rect: charRect
        });
      }
      textNodeGeometries.push({
        textLength: text.length,
        text: text.slice(0, 100),
        wholeRange: rangeRects(wholeTextRange, frameRect, viewportRect, managerRect),
        characterRects: charRects
      });
    }

    var headingScreenRect = toScreenRect(headingRect, frameRect);
    return {
      selection: heading.innerText || heading.textContent || '',
      tagName: heading.tagName,
      id: heading.id || '',
      className: typeof heading.className === 'string'
        ? heading.className
        : (heading.getAttribute('class') || ''),
      outerHTML: heading.outerHTML || unavailable(),
      inlineStyle: inlineStyleMetrics(heading),
      coordinateNotes: {
        iframeInternal: 'DOMRect coordinates returned inside the iframe document',
        iframeRelativeToManager: 'iframe outer rect + iframe-internal rect - manager container origin',
        webView: 'iframe outer rect + iframe-internal rect, in the parent WebView coordinate space'
      },
      rect: headingRect,
      clientRects: elementClientRects,
      rectRelativeToManager: headingScreenRect && managerRect ? {
        left: headingScreenRect.left - managerRect.left,
        top: headingScreenRect.top - managerRect.top,
        right: headingScreenRect.right - managerRect.left,
        bottom: headingScreenRect.bottom - managerRect.top
      } : null,
      rectRelativeToWebView: headingScreenRect,
      offsetLeft: readNumber(heading, 'offsetLeft'),
      offsetTop: readNumber(heading, 'offsetTop'),
      offsetWidth: readNumber(heading, 'offsetWidth'),
      offsetHeight: readNumber(heading, 'offsetHeight'),
      scrollWidth: readNumber(heading, 'scrollWidth'),
      scrollHeight: readNumber(heading, 'scrollHeight'),
      clientWidth: readNumber(heading, 'clientWidth'),
      clientHeight: readNumber(heading, 'clientHeight'),
      offsetParent: offsetParent ? {
        tagName: offsetParent.tagName,
        id: offsetParent.id || '',
        className: typeof offsetParent.className === 'string'
          ? offsetParent.className
          : (offsetParent.getAttribute('class') || ''),
        rect: rect(offsetParent),
        offsetLeft: readNumber(offsetParent, 'offsetLeft'),
        offsetTop: readNumber(offsetParent, 'offsetTop')
      } : null,
      computedStyle: detailedStyleMetrics(style),
      visible: visualContext(heading, frameRect, viewportRect, headingRect),
      ancestors: ancestors,
      ancestorsJson: JSON.stringify(ancestors),
      firstNegativeCoordinateAncestor: firstNegativeAncestor,
      firstPositioningOrTransformAncestor: firstPositioningAncestor,
      cssom: matchedCSSRules(document, cssTargets),
      clientRects: elementClientRects,
      clientRectsJson: JSON.stringify(elementClientRects),
      textNodes: textNodeGeometries,
      textNodesJson: JSON.stringify(textNodeGeometries)
    };
  }

  function elementMetrics(element, frameRect, viewportRect, containerRect) {
    var elementRect = rect(element);
    var screenRect = toScreenRect(elementRect, frameRect);
    var computed = element.ownerDocument.defaultView.getComputedStyle(element);
    var visibility = visualContext(element, frameRect, viewportRect, elementRect);
    return {
      tagName: element.tagName,
      id: element.id || '',
      className: typeof element.className === 'string'
        ? element.className
        : (element.getAttribute('class') || ''),
      textContentLength: (element.textContent || '').length,
      textContent: element.tagName === 'BODY' ? (element.innerText || '') : undefined,
      rect: elementRect,
      screenRect: screenRect,
      offsetWidth: readNumber(element, 'offsetWidth'),
      offsetHeight: readNumber(element, 'offsetHeight'),
      scrollWidth: readNumber(element, 'scrollWidth'),
      scrollHeight: readNumber(element, 'scrollHeight'),
      computedStyle: styleMetrics(element, computed),
      visibleByStyle: visibility.visibleByStyle,
      clippedByAncestor: visibility.clippedByAncestor,
      visibleAfterAncestorClipping: visibility.visibleAfterAncestorClipping,
      ancestorStyles: visibility.ancestorStyles,
      intersectsWebView: visibility.intersectsWebView,
      intersectsIframe: intersects(elementRect, frameRect
        ? { left: 0, top: 0, right: frameRect.width, bottom: frameRect.height }
        : null),
      intersectsManagerContainer: intersects(screenRect, containerRect)
    };
  }

  function rangeRects(range, frameRect, viewportRect, managerRect) {
    var boundingRect = rect(range);
    var clientRects = [];
    var sourceRects = range.getClientRects();
    var minX = Infinity;
    var maxX = -Infinity;
    for (var index = 0; index < sourceRects.length; index += 1) {
      var source = sourceRects[index];
      var item = {
        left: source.left,
        top: source.top,
        right: source.right,
        bottom: source.bottom,
        width: source.width,
        height: source.height
      };
      item.screenLeft = frameRect ? frameRect.left + source.left : null;
      item.screenRight = frameRect ? frameRect.left + source.right : null;
      var screenRect = frameRect ? {
        left: item.screenLeft,
        right: item.screenRight,
        top: frameRect.top + source.top,
        bottom: frameRect.top + source.bottom
      } : null;
      item.intersectsWebView = frameRect
        ? intersects(screenRect, viewportRect)
        : false;
      item.intersectsManagerContainer = intersects(screenRect, managerRect);
      clientRects.push(item);
      if (source.width > 0 || source.height > 0) {
        minX = Math.min(minX, source.left);
        maxX = Math.max(maxX, source.right);
      }
    }
    return {
      boundingRect: boundingRect,
      clientRects: clientRects,
      minX: minX === Infinity ? null : minX,
      maxX: maxX === -Infinity ? null : maxX,
      horizontalCoverage: minX === Infinity ? 0 : maxX - minX
    };
  }

  function captureGeometry(stage, eventLocation, phase) {
    var snapshot = baseSnapshot(stage, eventLocation, phase);
    if (!shouldCapture(snapshot)) return;
    var contents = currentContents(snapshot.href);
    var frame = currentFrame(contents);
    var frameRect = rect(frame);
    var document = contents && contents.document;
    var body = document && document.body;
    var viewportRect = {
      left: 0,
      top: 0,
      right: window.innerWidth,
      bottom: window.innerHeight
    };
    var managerRect = rect(renditionRef.manager && renditionRef.manager.container);
    var root = document && document.documentElement;
    var rangeTarget = contents && contents.content ? contents.content : body;
    var wholeRange = null;
    var wholeRangeGeometry = null;
    var textNodes = [];
    var elements = [];
    var textMinX = Infinity;
    var textMaxX = -Infinity;
    var images = [];

    if (document && body) {
      wholeRange = document.createRange();
      wholeRange.selectNodeContents(rangeTarget);
      wholeRangeGeometry = rangeRects(wholeRange, frameRect, viewportRect, managerRect);

      var walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT, null, false);
      var textNode;
      while ((textNode = walker.nextNode())) {
        var textRange = document.createRange();
        textRange.selectNodeContents(textNode);
        var geometry = rangeRects(textRange, frameRect, viewportRect, managerRect);
        var textParent = textNode.parentElement || body;
        var textVisibility = visualContext(
          textParent,
          frameRect,
          viewportRect,
          rect(textParent)
        );
        if (geometry.minX !== null) {
          textMinX = Math.min(textMinX, geometry.minX);
          textMaxX = Math.max(textMaxX, geometry.maxX);
        }
        textNodes.push({
          textLength: (textNode.textContent || '').length,
          nonWhitespaceLength: (textNode.textContent || '').trim().length,
          text: (textNode.textContent || '').slice(0, 100),
          parent: {
            tagName: textParent.tagName,
            id: textParent.id || '',
            className: textParent.className || ''
          },
          visibleByStyle: textVisibility.visibleByStyle,
          clippedByAncestor: textVisibility.clippedByAncestor,
          visibleAfterAncestorClipping: textVisibility.visibleAfterAncestorClipping,
          geometry: geometry
        });
      }

      var allElements = body.querySelectorAll('*');
      for (var elementIndex = 0; elementIndex < allElements.length; elementIndex += 1) {
        var element = allElements[elementIndex];
        elements.push(elementMetrics(element, frameRect, viewportRect, managerRect));
        if (element.tagName === 'IMG') {
          var imageRect = rect(element);
          var imageStyle = document.defaultView.getComputedStyle(element);
          images.push({
            src: element.currentSrc || element.src || '',
            complete: element.complete,
            naturalWidth: element.naturalWidth,
            naturalHeight: element.naturalHeight,
            displayedRect: imageRect,
            screenRect: toScreenRect(imageRect, frameRect),
            computedWidth: imageStyle.width,
            computedHeight: imageStyle.height
          });
        }
      }
    }

    var bodyStyle = body ? document.defaultView.getComputedStyle(body) : null;
    var rangeWidth = wholeRangeGeometry && wholeRangeGeometry.boundingRect
      ? wholeRangeGeometry.boundingRect.width
      : null;
    var epubjsTextWidth = unavailable();
    try {
      epubjsTextWidth = contents && typeof contents.textWidth === 'function'
        ? contents.textWidth()
        : unavailable();
    } catch (error) {
      epubjsTextWidth = 'error: ' + String(error);
    }
    var fonts = document && document.fonts;
    var fontCheck = unavailable();
    var fontCheckSpec = bodyStyle
      ? (bodyStyle.font || (bodyStyle.fontSize + ' ' + bodyStyle.fontFamily))
      : unavailable();
    if (fonts && bodyStyle && typeof fonts.check === 'function') {
      try {
        fontCheck = fonts.check(fontCheckSpec);
      } catch (error) {
        fontCheck = 'error: ' + String(error);
      }
    }

    snapshot.phase = 'geometry-sample-complete';
    snapshot.geometrySampleCompleted = true;
    snapshot.documentReadyState = document ? document.readyState : unavailable();
    snapshot.bodyInnerText = body ? (body.innerText || '') : unavailable();
    snapshot.bodyTextLength = body ? (body.innerText || body.textContent || '').length : unavailable();
    snapshot.documentDimensions = document ? {
      documentElement: root ? {
        clientWidth: readNumber(root, 'clientWidth'),
        scrollWidth: readNumber(root, 'scrollWidth'),
        scrollHeight: readNumber(root, 'scrollHeight')
      } : unavailable(),
      body: body ? {
        clientWidth: readNumber(body, 'clientWidth'),
        scrollWidth: readNumber(body, 'scrollWidth'),
        scrollHeight: readNumber(body, 'scrollHeight')
      } : unavailable()
    } : unavailable();
    snapshot.bodyGeometry = body
      ? elementMetrics(body, frameRect, viewportRect, managerRect)
      : unavailable();
    snapshot.bodyComputedStyle = bodyStyle ? styleMetrics(body, bodyStyle) : unavailable();
    snapshot.headingGeometry = headingGeometry(document, frameRect, viewportRect, managerRect);
    snapshot.range = {
      target: rangeTarget && rangeTarget.tagName ? rangeTarget.tagName : unavailable(),
      boundingRect: wholeRangeGeometry ? wholeRangeGeometry.boundingRect : unavailable(),
      clientRects: wholeRangeGeometry ? wholeRangeGeometry.clientRects : unavailable(),
      epubjsTextWidth: epubjsTextWidth,
      widthDifferenceFromIframe: typeof epubjsTextWidth === 'number'
        && typeof snapshot.iframeWidth === 'number'
        ? epubjsTextWidth - snapshot.iframeWidth
        : unavailable(),
      textNodeMinX: textMinX === Infinity ? null : textMinX,
      textNodeMaxX: textMaxX === -Infinity ? null : textMaxX,
      textNodeHorizontalCoverage: textMinX === Infinity ? 0 : textMaxX - textMinX,
      textNodeCount: textNodes.length,
      textNodes: textNodes
    };
    snapshot.elements = elements;
    snapshot.images = images;
    snapshot.fonts = {
      status: fonts ? fonts.status : unavailable(),
      checkForBodyFont: fontCheck,
      checkSpec: fontCheckSpec,
      bodyFont: bodyStyle ? bodyStyle.font : unavailable()
    };

    var visibleTextNodeCount = 0;
    var visibleElementCount = 0;
    var visibleImageCount = 0;
    for (var textIndex = 0; textIndex < textNodes.length; textIndex += 1) {
      if (textNodes[textIndex].nonWhitespaceLength > 0
        && textNodes[textIndex].visibleByStyle
        && textNodes[textIndex].visibleAfterAncestorClipping
        && textNodes[textIndex].geometry.clientRects.some(function (item) {
        return item.intersectsWebView && item.intersectsManagerContainer;
      })) visibleTextNodeCount += 1;
    }
    for (var visibleIndex = 0; visibleIndex < elements.length; visibleIndex += 1) {
      if (elements[visibleIndex].visibleByStyle
        && elements[visibleIndex].visibleAfterAncestorClipping
        && elements[visibleIndex].intersectsWebView
        && elements[visibleIndex].intersectsManagerContainer) {
        visibleElementCount += 1;
        if (elements[visibleIndex].tagName === 'IMG') visibleImageCount += 1;
      }
    }
    snapshot.currentViewportContent = {
      visibleTextNodeCount: visibleTextNodeCount,
      visibleElementCount: visibleElementCount,
      visibleImageCount: visibleImageCount,
      classification: visibleTextNodeCount > 0
        ? 'text intersects WebView viewport'
        : visibleImageCount > 0
          ? 'non-text image intersects WebView viewport'
          : visibleElementCount > 0
            ? 'non-text element intersects WebView viewport'
            : 'no measured content intersects WebView viewport',
      iframeIntersectsWebView: intersects(frameRect, viewportRect),
      iframeIntersectsManagerContainer: intersects(frameRect, managerRect)
    };
    var elementExtents = elements.filter(function (element) {
      return element.rect && element.rect.width > 0;
    }).map(function (element) {
      return {
        tagName: element.tagName,
        id: element.id,
        className: element.className,
        left: element.rect.left,
        right: element.rect.right,
        width: element.rect.width,
        computedWidth: element.computedStyle.width
      };
    }).sort(function (first, second) {
      return second.right - first.right;
    });
    var textNodeExtents = textNodes.filter(function (textNode) {
      return textNode.geometry.minX !== null;
    }).map(function (textNode) {
      var parent = textNode.parent;
      return {
        parentTagName: parent.tagName,
        parentId: parent.id,
        parentClassName: parent.className,
        textLength: textNode.textLength,
        text: textNode.text,
        minX: textNode.geometry.minX,
        maxX: textNode.geometry.maxX,
        horizontalCoverage: textNode.geometry.horizontalCoverage,
        clientRects: textNode.geometry.clientRects
      };
    });
    var textNodesByLeftEdge = textNodeExtents.slice().sort(function (first, second) {
      return first.minX - second.minX;
    });
    var textNodesByRightEdge = textNodeExtents.slice().sort(function (first, second) {
      return second.maxX - first.maxX;
    });
    snapshot.horizontalExtents = {
      textMinX: textMinX === Infinity ? null : textMinX,
      textMaxX: textMaxX === -Infinity ? null : textMaxX,
      textCoverage: textMinX === Infinity ? 0 : textMaxX - textMinX,
      textNodeWithMostNegativeLeftJson: textNodesByLeftEdge.length
        ? JSON.stringify(textNodesByLeftEdge[0])
        : null,
      textNodeWithFarthestRightJson: textNodesByRightEdge.length
        ? JSON.stringify(textNodesByRightEdge[0])
        : null,
      elementsWithFarthestRightEdgeJson: JSON.stringify(elementExtents.slice(0, 10))
    };
    push(snapshot);
  }

  function scheduleGeometry(stage, eventLocation) {
    var snapshot = baseSnapshot(stage, eventLocation, 'geometry-sample-scheduled');
    if (!shouldCapture(snapshot)) return;
    window.requestAnimationFrame(function () {
      window.requestAnimationFrame(function () {
        try {
          captureGeometry(stage, eventLocation, 'geometry-sample-complete');
        } catch (error) {
          push({
            type: 'lingua.paginationRuntimeDiagnostic',
            stage: stage,
            phase: 'geometry-sample-error',
            timestamp: window.performance && typeof window.performance.now === 'function'
              ? window.performance.now()
              : unavailable(),
            wallClockTimestamp: Date.now(),
            href: eventLocation && eventLocation.start ? eventLocation.start.href : null,
            error: String(error)
          });
        }
      });
    });
  }

  function wrapMethod(name, stage) {
    var original = renditionRef[name];
    if (typeof original !== 'function') return;
    renditionRef[name] = function () {
      var args = Array.prototype.slice.call(arguments);
      emitEvent(stage, null, 'requested', {
        target: name === 'display' ? (args.length ? String(args[0]) : null) : undefined
      });
      var result = original.apply(this, arguments);
      if (result && typeof result.then === 'function') {
        result.then(function () {
          emitEvent(stage, null, 'settled');
        }, function (error) {
          emitEvent(stage, null, 'rejected', { error: String(error) });
        });
      }
      return result;
    };
  }

  wrapMethod('display', 'display');
  wrapMethod('next', 'next');
  wrapMethod('prev', 'previous');

  renditionRef.on('layout', function (layout, updated) {
    emitEvent('layout', null, 'layout-event', {
      eventLayout: layout || null,
      changedProperties: updated || null
    });
    scheduleGeometry('layout', null);
  });
  renditionRef.on('displayed', function (section) {
    emitEvent('display', null, 'section-displayed', {
      sectionHref: section && section.href ? section.href : null
    });
    scheduleGeometry('display', null);
  });
  renditionRef.on('rendered', function (section) {
    diagnostic.lastRenderedHref = section && section.href ? section.href : null;
    emitEvent('rendered', null, 'section-render-complete', {
      sectionHref: diagnostic.lastRenderedHref
    });
    scheduleGeometry('rendered', null);
  });
  renditionRef.on('relocated', function (location) {
    emitEvent('relocated', location, 'page-position-updated', {
      sectionRenderObservedForHref: diagnostic.lastRenderedHref
        && location && location.start
        ? diagnostic.lastRenderedHref === location.start.href
        : false
    });
    scheduleGeometry('relocated', location);
  });

  emitEvent('diagnostics', null, 'installed');
  return true;
})(); true;`;
