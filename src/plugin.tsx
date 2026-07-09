import React from "react";
import { createInterceptor } from "@orderly.network/plugin-core";
import type { OrderlySDK } from "@orderly.network/plugin-core";
import { LocaleProvider } from "./i18n";
import { MarketsExplorer } from "./components/marketsExplorer";
import type { OrderlyPluginOptions } from "./types/plugin";

/**
 * Register the Dextrous.Finance RWA Markets plugin.
 * Appends an RWA markets explorer (stocks, indices, forex, commodities)
 * below the desktop trading layout.
 */
export function registerOrderlyPlugin(options: OrderlyPluginOptions = {}) {
  return (SDK: OrderlySDK) => {
    SDK.registerPlugin({
      id: "dextrous-finance-rwa-markets",
      name: "Dextrous.Finance RWA Markets",
      version: "0.0.1",
      orderlyVersion: ">=3.0.0-beta.1",

      interceptors: [
        createInterceptor(
          "Trading.Layout.Desktop",
          (Original, props, _api) => (
            <>
              <Original {...props} />
              <LocaleProvider>
                <MarketsExplorer
                  className={options.className}
                  title={options.title}
                  perpBasePath={options.perpBasePath}
                />
              </LocaleProvider>
            </>
          ),
        ),
      ],

      setup: (_api) => {
        // Non-UI logic: event subscriptions, logging, etc.
      },
    });
  };
}
