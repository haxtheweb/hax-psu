import{HAX_CAPABILITY as e}from"./2bba245e.js";
/**
 * Copyright 2026 The Pennsylvania State University
 * @license Apache-2.0, see LICENSE for full text.
 *
 * DesignSystemTemplates.js
 * ------------------------
 * One publishing path for the templates a design system ships
 * (haxtheweb/issues#3040). A design system names its template list when it
 * registers with the DesignSystemManager:
 *
 *   manager.addDesignSystem({
 *     name: "patternfly",
 *     ...
 *     templates: {
 *       importer: () => import("./PatternflyTemplates.js"),
 *       exportName: "patternflyTemplates", // an array, or a function returning one
 *     },
 *   });
 *
 * Each template uses the DDD pattern entry shape (see DDDPatternLibrary.js):
 *   { id, title, description, components: [tag, ...], html,
 *     hax: { publish: "stax-page" | "stax-area", templateType: "page" | "area" } }
 *
 * Rules this module keeps:
 *  - A template is listed only while its design system is active, or a
 *    dialect of it is (DesignSystemManager.isActiveCompatible). Switching to
 *    an unrelated system takes its templates back out of the editor.
 *  - Every component a template names must be HAX-capable, so what it
 *    inserts stays editable in HAX; templates naming anything else are left
 *    out and reported as gaps.
 *  - Every tag in the recipe must be one it names in `components`, so the
 *    capability gate sees the whole recipe.
 *  - Block templates honour platformAllows("blockTemplates") and page
 *    templates platformAllows("pageTemplates").
 *  - Nothing loads outside the HAX editor: the template lists are dynamic
 *    imports pulled in only once a HAX store exists.
 */const t="design-system:",n=new Set(["a","b","blockquote","br","code","div","em","figcaption","figure","h1","h2","h3","h4","h5","h6","hr","i","li","mark","ol","p","span","strong","sub","sup","table","tbody","td","th","thead","tr","u","ul"]);function s(e,n){return`${t}${e}:${n}`}function a(e){const t=[],n=/<([a-zA-Z][a-zA-Z0-9-]*)/g;let s=n.exec(e||"");for(;s;){const a=s[1].toLowerCase();t.includes(a)||t.push(a),s=n.exec(e||"")}return t}function o(e){const t=e.components||[];return a(e.html).filter(e=>!n.has(e)&&!t.includes(e))}function i(t,n){return!0===e[t]||!1!==e[t]&&!!(n&&n.elementList&&n.elementList[t])}function r(e,t){const n=o(e);if(n.length>0)return{reason:"recipe uses tags it does not list as components",components:n};const s=(e.components||[]).filter(e=>!i(e,t));return s.length>0?{reason:"non-HAX-capable component referenced",components:s}:null}const l={};async function c(e){if(!e||!e.templates)return[];if(l[e.name])return l[e.name];const t=e.templates;let n=[];try{if(Array.isArray(t))n=t;else if("function"==typeof t.importer){const e=await t.importer(),s=t.exportName?e[t.exportName]:e.default;n="function"==typeof s?await s():s}}catch(e){console.warn(e),n=[]}return l[e.name]=Array.isArray(n)?n:[],l[e.name]}function m(e,t){const n=t.title||t.name;return{title:e.title,image:"",author:n,description:e.description,status:"available",rating:"0",tags:["design-system",t.name,e.hax.templateType],templateType:e.hax.templateType,source:n,designSystem:t.name,haxsgId:s(t.name,e.id)}}function p(e,t){const n=[];if(!e||!Array.isArray(e.staxList))return n;const s=e.staxList.filter(e=>{const s=e&&e.details;return!s||!s.designSystem||(!!t.includes(s.designSystem)||(n.push(s.haxsgId),!1))});return n.length>0&&(s.forEach((e,t)=>{e.index=t}),e.staxList=s,"function"==typeof e.write&&e.write("staxList",e.staxList,e)),n}async function u(e,t,n){if(!globalThis.document||"function"!=typeof e.htmlToHaxElements)return!1;let s=[];try{s=await e.htmlToHaxElements(t.html)}catch{return!1}if(!s||0===s.length)return!1;const a=globalThis.document.createElement("hax-stax");return a.data={details:m(t,n),stax:s},e.appendChild(a),!0}async function h(e,t){const n={registered:[],removed:[],skipped:[],gaps:[]};if(!e||!t)return n;const a=t.active&&"function"==typeof t.systemChain?t.systemChain(t.active):[],o=a.map(e=>e.name);n.removed=p(e,o);const i={area:!e.platformAllows||e.platformAllows("blockTemplates"),page:!e.platformAllows||e.platformAllows("pageTemplates")},l=new Set((e.staxList||[]).map(e=>e&&e.details&&e.details.haxsgId).filter(Boolean));for(const t of a){const a=await c(t);for(const o of a){const a=s(t.name,o.id),c=o.hax&&o.hax.publish;if("stax-page"!==c&&"stax-area"!==c)continue;if(l.has(a))continue;const m=r(o,e);if(m){n.gaps.push({id:a,title:o.title,...m});continue}const p="stax-page"===c?"page":"area";i[p]?await u(e,o,t)&&(l.add(a),n.registered.push(a)):n.skipped.push({id:a,reason:("page"===p?"pageTemplates":"blockTemplates")+" not allowed on this platform"})}}return n}function d(){if(globalThis.__designSystemTemplatesActive)return;globalThis.__designSystemTemplatesActive=!0;let e=Promise.resolve();const t=()=>(e=e.then(()=>{const e=globalThis.HaxStore&&globalThis.HaxStore.instance,t=globalThis.DesignSystemManager&&globalThis.DesignSystemManager.instance;return e&&t?h(e,t).catch(e=>{console.warn(e)}):null}),e);t(),globalThis.addEventListener&&(globalThis.addEventListener("hax-store-ready",t),globalThis.addEventListener("design-system-active-changed",t))}export{t as DESIGN_SYSTEM_STAX_PREFIX,d as activateDesignSystemTemplates,s as designSystemStaxId,i as isHaxCapable,c as loadSystemTemplates,a as recipeTags,p as removeIncompatibleTemplates,h as syncDesignSystemTemplates,r as templateGap,o as unlistedRecipeTags};
