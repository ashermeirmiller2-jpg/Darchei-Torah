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
        <link rel="preload" as="fetch" href="/shivti-summaries.json" crossOrigin="anonymous" />
        <link rel="preload" as="image" type="image/webp" fetchPriority="high" href="/rabbi-photos/1eNV9MeCyZWejPiBR07dxbnqhHea6fsT7.webp" />
        <link rel="preload" as="image" type="image/webp" fetchPriority="high" href="/rabbi-photos/1pXvygqjWTD8hY-9FB7U_ojfYpEPsJ9NG.webp" />
        <link rel="preload" as="image" type="image/webp" fetchPriority="high" href="/rabbi-photos/torahanytime-rabbi-657.webp" />
        <link rel="preload" as="image" type="image/webp" fetchPriority="high" href="/rabbi-photos/torahanytime-rabbi-414.webp" />
        <link rel="preload" as="image" type="image/webp" fetchPriority="high" href="/rabbi-photos/1TpJt2G7KeTjLnJelL2LFIcH-h3BOl24E.webp" />
        <link rel="preload" as="image" type="image/webp" fetchPriority="high" href="/rabbi-photos/1AtA-Pol_lcI_rObUeB1u-dYYgSW4fiwh.webp" />
        <link rel="preload" as="image" type="image/webp" fetchPriority="high" href="/rabbi-photos/1QxBBOurQdTPUZH2YeW9bbypf2rP_06vc.webp" />
        <link rel="preload" as="image" type="image/webp" fetchPriority="high" href="/rabbi-photos/1RUdVkhTp-0rd7zLckCoOPJ9zRGM3HkER.webp" />
        <link rel="preload" as="image" type="image/webp" fetchPriority="high" href="/rabbi-photos/1jZ1I_CLH9XoHTYWpRNY-vDWntPsDgFWt.webp" />
        <link rel="preload" as="image" type="image/webp" fetchPriority="high" href="/rabbi-photos/1eC461XJ7SLfBh3-9l7fBr6eJO1BCUVrw.webp" />
        <link rel="preload" as="image" type="image/webp" fetchPriority="high" href="/rabbi-photos/1DPfXYcmfPh8G6MlJw1WStFaucMaCiwrf.webp" />
        <link rel="preload" as="image" type="image/webp" fetchPriority="high" href="/rabbi-photos/1vuGEc3G2kGxEUaWeZyhBXQAHiEKlqDYo.webp" />
        <link rel="preconnect" href="https://shivti-audio.ashermiller.workers.dev" crossOrigin="anonymous" />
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
                display: flex;
                align-items: center;
                background: #ffffff !important;
                border: 1.5px solid #15827d !important;
                border-radius: 16px !important;
                box-shadow: 0 2px 10px rgba(13, 47, 74, 0.08) !important;
                transition: box-shadow 160ms ease, border-color 160ms ease !important;
                overflow: visible !important;
              }
              [data-shivti-search="hero"] {
                border-radius: 18px !important;
                box-shadow: 0 3px 14px rgba(13, 47, 74, 0.09) !important;
              }
              [data-shivti-search="bar"]:hover,
              [data-shivti-search="hero"]:hover {
                border-color: #19a098 !important;
                box-shadow: 0 4px 16px rgba(13, 47, 74, 0.12) !important;
              }
              [data-shivti-search="bar"]:focus-within,
              [data-shivti-search="hero"]:focus-within {
                border-color: #0f7e78 !important;
                box-shadow:
                  0 4px 18px rgba(13, 47, 74, 0.12),
                  0 0 0 3px rgba(21, 130, 125, 0.18) !important;
              }
              [data-shivti-search="bar"] input:focus,
              [data-shivti-search="hero"] input:focus {
                outline: none !important;
              }
              [data-shivti-search="icon"] {
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                align-self: center !important;
                background: #edf6f5 !important;
                border: 1px solid rgba(21, 130, 125, 0.18) !important;
                border-radius: 10px !important;
                padding: 6px !important;
                box-shadow: none !important;
              }
              [data-shivti-search="btn"] {
                display: inline-flex !important;
                align-items: center !important;
                justify-content: center !important;
                align-self: center !important;
                height: 38px !important;
                padding: 0 18px !important;
                margin: 0 !important;
                line-height: 1 !important;
                background: linear-gradient(180deg, #178d86 0%, #0f7671 100%) !important;
                border: 1px solid #0e6863 !important;
                border-radius: 11px !important;
                box-shadow: 0 1px 2px rgba(11, 79, 76, 0.16) !important;
                transition: background-color 120ms ease, filter 120ms ease, transform 100ms ease !important;
                cursor: pointer !important;
              }
              [data-shivti-search="btn"]:hover {
                filter: brightness(1.06);
                box-shadow: 0 2px 6px rgba(11, 79, 76, 0.22) !important;
              }
              [data-shivti-search="btn"]:active {
                transform: translateY(1px);
                filter: brightness(0.97);
                box-shadow: none !important;
              }
              [data-shivti-search="chip"] {
                background: #edf6f5 !important;
                border: 1px solid rgba(21, 130, 125, 0.24) !important;
                box-shadow: none !important;
                transition: background-color 140ms ease, border-color 140ms ease !important;
                cursor: pointer !important;
              }
              [data-shivti-search="chip"]:hover {
                background: #e1f1ef !important;
                border-color: rgba(21, 130, 125, 0.42) !important;
              }
              [data-shivti-search="chip"]:active {
                background: #d5eae7 !important;
              }
              html[data-theme="dark"] [data-shivti-search="bar"],
              html[data-theme="dark"] [data-shivti-search="hero"] {
                background: #142638 !important;
                border-color: #3ec8be !important;
                box-shadow: 0 2px 12px rgba(0, 0, 0, 0.3) !important;
              }
              html[data-theme="dark"] [data-shivti-search="bar"]:focus-within,
              html[data-theme="dark"] [data-shivti-search="hero"]:focus-within {
                box-shadow:
                  0 4px 16px rgba(0, 0, 0, 0.35),
                  0 0 0 3px rgba(62, 200, 190, 0.24) !important;
              }
              html[data-theme="dark"] [data-shivti-search="icon"] {
                background: #1b364a !important;
                border-color: rgba(62, 200, 190, 0.28) !important;
                box-shadow: none !important;
              }
              html[data-theme="dark"] [data-shivti-search="chip"] {
                background: #1a3145 !important;
                border-color: rgba(62, 200, 190, 0.28) !important;
                box-shadow: none !important;
              }
            `,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
