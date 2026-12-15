import { Navigation, QuickAccessTab, Router } from "@decky/ui";
import { useEffect } from "react";

export const OpenPanelRoute = () => {
  useEffect(() => {
    if (window.history.length > 1) Navigation.NavigateBack();
    else Router.Navigate("/library/home");
    setTimeout(() => {
      (window as any).DeckyPluginLoader?.deckyState?.setActivePlugin("Deckcord");
      Navigation.OpenQuickAccessMenu(QuickAccessTab.Decky);
    }, 150);
  }, []);
  return <div />;
};
