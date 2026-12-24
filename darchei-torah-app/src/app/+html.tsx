import { ScrollViewStyleReset } from 'expo-router/html';
import type { PropsWithChildren } from 'react';

export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no" />
        <ScrollViewStyleReset />
        <link rel="preload" as="fetch" href="/shivti-catalog.json" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://darchei-torah.onrender.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://proxier.torahanytime.com" crossOrigin="anonymous" />
        <link rel="preconnect" href="https://lakewoodafyomi.appspot.com" crossOrigin="anonymous" />
        <script
          dangerouslySetInnerHTML={{
            __html:
              "try{var t=localStorage.getItem('shivti:theme');if(t==='dark'||(!t&&window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches)){document.documentElement.dataset.theme='dark';document.documentElement.style.colorScheme='dark';document.documentElement.style.backgroundColor='#0b1622';document.documentElement.style.color='#e6eef5';}}catch(e){}try{window.__SHIVTI_CATALOG_PROMISE__=fetch('/shivti-catalog.json').then(function(r){return r.ok?r.json():null}).catch(function(){return null});}catch(e){}",
          }}
        />
        <style
          dangerouslySetInnerHTML={{
            __html: `
              [data-shivti-search="bar"],
              [data-shivti-search="hero"] {
                position: relative;
                background: linear-gradient(180deg, #ffffff 0%, #f1f7fa 100%) !important;
                border: 2px solid #15827d !important;
                border-radius: 18px !important;
                box-shadow:
                  inset 0 1.5px 0 rgba(255, 255, 255, 0.98),
                  inset 0 -1px 0 rgba(16, 110, 108, 0.08),
                  0 4px 0 rgba(13, 104, 101, 0.22),
                  0 10px 26px rgba(13, 47, 74, 0.14) !important;
                transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1),
                            box-shadow 180ms cubic-bezier(0.22, 1, 0.36, 1),
                            border-color 180ms ease !important;
                transform: translateY(0);
                overflow: visible !important;
              }
              [data-shivti-search="hero"] {
                border-radius: 20px !important;
                border-color: #49c4bd !important;
                box-shadow:
                  inset 0 2px 0 rgba(255, 255, 255, 0.98),
                  0 5px 0 rgba(24, 130, 126, 0.42),
                  0 16px 38px rgba(4, 18, 32, 0.38),
                  0 0 0 2px rgba(73, 196, 189, 0.18) !important;
              }
              [data-shivti-search="bar"]:hover,
              [data-shivti-search="hero"]:hover {
                transform: translateY(-2px);
                border-color: #19a098 !important;
                box-shadow:
                  inset 0 2px 0 rgba(255, 255, 255, 1),
                  0 6px 0 rgba(13, 104, 101, 0.26),
                  0 16px 34px rgba(13, 47, 74, 0.18),
                  0 0 0 3px rgba(23, 150, 143, 0.16) !important;
              }
              [data-shivti-search="bar"]:focus-within,
              [data-shivti-search="hero"]:focus-within {
                transform: translateY(-2px);
                border-color: #19a39b !important;
                box-shadow:
                  inset 0 2px 0 rgba(255, 255, 255, 1),
                  0 6px 0 rgba(13, 104, 101, 0.32),
                  0 18px 40px rgba(13, 47, 74, 0.22),
                  0 0 0 5px rgba(25, 163, 155, 0.26) !important;
              }
              [data-shivti-search="bar"] input:focus,
              [data-shivti-search="hero"] input:focus {
                outline: none !important;
              }
              [data-shivti-search="icon"] {
                background: linear-gradient(180deg, #e7f6f5 0%, #cdebe8 100%) !important;
                border: 1px solid rgba(21, 130, 125, 0.26) !important;
                border-radius: 11px !important;
                padding: 6px !important;
                box-shadow:
                  inset 0 1px 0 rgba(255, 255, 255, 0.9),
                  0 2px 0 rgba(16, 110, 108, 0.18) !important;
              }
              [data-shivti-search="btn"] {
                background: linear-gradient(180deg, #21a89f 0%, #116f6b 100%) !important;
                border: 1px solid #0e5f5b !important;
                border-radius: 12px !important;
                box-shadow:
                  inset 0 1px 0 rgba(255, 255, 255, 0.38),
                  0 3px 0 #0a4946,
                  0 7px 14px rgba(11, 79, 76, 0.34) !important;
                transition: transform 120ms cubic-bezier(0.22, 1, 0.36, 1),
                            box-shadow 120ms cubic-bezier(0.22, 1, 0.36, 1),
                            filter 120ms ease !important;
                cursor: pointer !important;
              }
              [data-shivti-search="btn"]:hover {
                transform: translateY(-1px);
                filter: brightness(1.06);
                box-shadow:
                  inset 0 1px 0 rgba(255, 255, 255, 0.45),
                  0 4px 0 #0a4946,
                  0 10px 18px rgba(11, 79, 76, 0.4) !important;
              }
              [data-shivti-search="btn"]:active {
                transform: translateY(2px);
                box-shadow:
                  inset 0 1px 2px rgba(0, 0, 0, 0.18),
                  0 1px 0 #0a4946,
                  0 2px 6px rgba(11, 79, 76, 0.28) !important;
              }
              [data-shivti-search="chip"] {
                background: linear-gradient(180deg, #f3faf9 0%, #dff0ee 100%) !important;
                border: 1px solid rgba(21, 130, 125, 0.3) !important;
                box-shadow:
                  inset 0 1px 0 rgba(255, 255, 255, 0.9),
                  0 2px 0 rgba(16, 110, 108, 0.16) !important;
                transition: transform 140ms ease, box-shadow 140ms ease !important;
                cursor: pointer !important;
              }
              [data-shivti-search="chip"]:hover {
                transform: translateY(-1.5px);
                box-shadow:
                  inset 0 1px 0 rgba(255, 255, 255, 1),
                  0 3px 0 rgba(16, 110, 108, 0.22),
                  0 6px 12px rgba(13, 47, 74, 0.12) !important;
              }
              [data-shivti-search="chip"]:active {
                transform: translateY(1px);
                box-shadow: 0 1px 0 rgba(16, 110, 108, 0.18) !important;
              }
              html[data-theme="dark"] [data-shivti-search="bar"],
              html[data-theme="dark"] [data-shivti-search="hero"] {
                background: linear-gradient(180deg, #1b3146 0%, #102030 100%) !important;
                border-color: #3ec8be !important;
                box-shadow:
                  inset 0 1px 0 rgba(255, 255, 255, 0.14),
                  0 4px 0 rgba(8, 22, 34, 0.8),
                  0 12px 30px rgba(0, 0, 0, 0.45),
                  0 0 0 1px rgba(62, 200, 190, 0.2) !important;
              }
              html[data-theme="dark"] [data-shivti-search="bar"]:focus-within,
              html[data-theme="dark"] [data-shivti-search="hero"]:focus-within {
                box-shadow:
                  inset 0 1px 0 rgba(255, 255, 255, 0.18),
                  0 5px 0 rgba(8, 22, 34, 0.85),
                  0 16px 36px rgba(0, 0, 0, 0.55),
                  0 0 0 4px rgba(62, 200, 190, 0.28) !important;
              }
              html[data-theme="dark"] [data-shivti-search="icon"] {
                background: linear-gradient(180deg, #214357 0%, #173142 100%) !important;
                border-color: rgba(62, 200, 190, 0.35) !important;
                box-shadow: 0 2px 0 rgba(0, 0, 0, 0.4) !important;
              }
              html[data-theme="dark"] [data-shivti-search="chip"] {
                background: linear-gradient(180deg, #1d364d 0%, #142739 100%) !important;
                border-color: rgba(62, 200, 190, 0.35) !important;
                box-shadow: 0 2px 0 rgba(0, 0, 0, 0.4) !important;
              }
            `,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
