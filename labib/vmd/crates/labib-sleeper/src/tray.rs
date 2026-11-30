//! The tray icon while Labib rests: "Labib is resting — click to open". On Linux a StatusNotifierItem over D-Bus
//! (ksni, pure Rust: no GTK, no image decoder; the picture comes as raw ARGB32 that Labib wrote before resting).
//! Clicking it, or "Open Labib", wakes Labib; "Quit Labib" ends the sleeper without starting it (Labib fully off).
//! Where the desktop shows no StatusNotifierItems (GNOME without the AppIndicator extension) there is simply none.

use std::sync::mpsc::Sender;

use crate::plan::TrayPlan;
use crate::{log, Event};

#[cfg(all(target_os = "linux", feature = "tray"))]
mod sni {
    use super::*;
    use ksni::blocking::TrayMethods;

    struct Resting {
        plan: TrayPlan,
        icon: Vec<ksni::Icon>,
        tx: Sender<Event>,
    }

    impl ksni::Tray for Resting {
        fn id(&self) -> String { "labib".into() }
        fn title(&self) -> String { self.plan.title.clone() }
        fn category(&self) -> ksni::Category { ksni::Category::ApplicationStatus }
        fn icon_name(&self) -> String { if self.icon.is_empty() { self.plan.icon_name.clone().unwrap_or_default() } else { String::new() } }
        fn icon_pixmap(&self) -> Vec<ksni::Icon> { self.icon.clone() }
        fn tool_tip(&self) -> ksni::ToolTip {
            ksni::ToolTip { title: self.plan.tooltip.clone(), description: String::new(), icon_name: String::new(), icon_pixmap: Vec::new() }
        }
        fn activate(&mut self, _x: i32, _y: i32) { let _ = self.tx.send(Event::Wake("the tray icon was clicked".into())); }
        fn menu(&self) -> Vec<ksni::MenuItem<Self>> {
            use ksni::menu::StandardItem;
            vec![
                StandardItem {
                    label: self.plan.open_label.clone(),
                    activate: Box::new(|t: &mut Self| { let _ = t.tx.send(Event::Wake("Open Labib in the tray menu".into())); }),
                    ..Default::default()
                }
                .into(),
                ksni::MenuItem::Separator,
                StandardItem {
                    label: self.plan.quit_label.clone(),
                    activate: Box::new(|t: &mut Self| { let _ = t.tx.send(Event::Exit("Quit Labib in the tray menu".into())); }),
                    ..Default::default()
                }
                .into(),
            ]
        }
        fn watcher_offline(&self, _reason: ksni::OfflineReason) -> bool {
            log("tray: the desktop's tray went away");
            true
        }
    }

    pub fn spawn(plan: TrayPlan, tx: Sender<Event>) -> Option<Box<dyn std::any::Any>> {
        let icon = plan.icon.as_ref().and_then(|i| {
            let data = std::fs::read(&i.path).ok()?;
            (data.len() == (i.width * i.height * 4) as usize).then_some(ksni::Icon { width: i.width, height: i.height, data })
        });
        let t = Resting { plan, icon: icon.into_iter().collect(), tx };
        match t.spawn() {
            Ok(handle) => { log("tray: showing the resting icon"); Some(Box::new(handle)) }
            Err(e) => { log(&format!("tray: none here ({e})")); None }
        }
    }
}

/// Shows the icon; what comes back keeps it up (dropping it is fine: the process ends right after).
pub fn spawn(plan: TrayPlan, tx: Sender<Event>) -> Option<Box<dyn std::any::Any>> {
    #[cfg(all(target_os = "linux", feature = "tray"))]
    { sni::spawn(plan, tx) }
    #[cfg(not(all(target_os = "linux", feature = "tray")))]
    { let _ = (plan, tx); log("tray: not built into this sleeper"); None }
}
