//! Where a finding was seen (D-160): the app, the page and the screen. Pure; reading them is in `native/browser.rs`.

use serde::{Deserialize, Serialize};
use ts_rs::TS;

/// Longer than any address a person would want to keep.
pub const MAX_ADDRESS: usize = 2048;

/// What is noted by itself when a picture is taken. Everything may be empty.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Seen {
    pub app: String,
    pub address: String,
    pub page_title: String,
    pub system: String,
}

/// The browsers that say which page they show. Firefox does not.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "snake_case")]
#[ts(export)]
pub enum Browser {
    Chrome,
    Edge,
    Brave,
    Arc,
    Dia,
    Safari,
}

impl Browser {
    const ALL: [Self; 6] = [
        Self::Chrome,
        Self::Edge,
        Self::Brave,
        Self::Arc,
        Self::Dia,
        Self::Safari,
    ];

    pub const fn bundle_id(self) -> &'static str {
        match self {
            Self::Chrome => "com.google.Chrome",
            Self::Edge => "com.microsoft.edgemac",
            Self::Brave => "com.brave.Browser",
            Self::Arc => "company.thebrowser.Browser",
            Self::Dia => "company.thebrowser.dia",
            Self::Safari => "com.apple.Safari",
        }
    }

    pub fn from_bundle_id(id: &str) -> Option<Self> {
        Self::ALL
            .into_iter()
            .find(|browser| browser.bundle_id() == id)
    }

    /// As in the address of the card (`&browser=`), the same as its serialized name.
    pub const fn key(self) -> &'static str {
        match self {
            Self::Chrome => "chrome",
            Self::Edge => "edge",
            Self::Brave => "brave",
            Self::Arc => "arc",
            Self::Dia => "dia",
            Self::Safari => "safari",
        }
    }

    /// Asks for the address and the title of the tab in front, a line each. Made of constants only.
    pub fn script(self) -> String {
        let (tab, title) = match self {
            Self::Safari => ("current tab", "name"),
            _ => ("active tab", "title"),
        };
        format!(
            "tell application id \"{}\"\nset seen to {tab} of front window\nreturn (URL of seen) & linefeed & ({title} of seen)\nend tell",
            self.bundle_id()
        )
    }
}

/// The page a browser shows.
#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct Page {
    pub address: String,
    pub title: String,
}

/// What the script of a browser printed. A page without a web address (a new tab, a file, settings) is none.
pub fn page_from(output: &str) -> Option<Page> {
    let (address, title) = output.split_once('\n').unwrap_or((output, ""));
    Some(Page {
        address: clean_address(address)?,
        title: title.split_whitespace().collect::<Vec<_>>().join(" "),
    })
}

/// An address as it is kept when Pewit reads it by itself: only `http` and `https`, without a name and password, and
/// without the query and the fragment, which can hold tokens and customers' data. A fragment that is a page of an app
/// (`#/orders/7`) stays, without its own query.
pub fn clean_address(raw: &str) -> Option<String> {
    let raw = raw.trim();
    if raw.len() > MAX_ADDRESS || raw.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return None;
    }
    let (scheme, rest) = raw.split_once("://")?;
    let scheme = scheme.to_ascii_lowercase();
    if scheme != "http" && scheme != "https" {
        return None;
    }
    let (before, fragment) = rest.split_once('#').unwrap_or((rest, ""));
    let before = before.split('?').next().unwrap_or_default();
    let (host, path) = match before.find('/') {
        Some(at) => before.split_at(at),
        None => (before, ""),
    };
    let host = host.rsplit('@').next().unwrap_or_default();
    if host.is_empty() {
        return None;
    }
    let route = if fragment.starts_with('/') || fragment.starts_with("!/") {
        format!("#{}", fragment.split('?').next().unwrap_or_default())
    } else {
        String::new()
    };
    Some(format!("{scheme}://{host}{path}{route}"))
}

/// The display a finding was seen on, in points.
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Display {
    pub width: f64,
    pub height: f64,
    pub scale: f64,
}

/// "macOS 26.2, 1512 × 982 @2x".
pub fn system_line((major, minor): (isize, isize), display: Option<Display>) -> String {
    let system = format!("macOS {major}.{minor}");
    match display {
        Some(Display {
            width,
            height,
            scale,
        }) => format!("{system}, {width:.0} × {height:.0} @{scale}x"),
        None => system,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_address_loses_what_can_be_private() {
        let cases = [
            (
                "https://shop.test/orders/7?token=abc&x=1",
                "https://shop.test/orders/7",
            ),
            (
                "HTTPS://ana:secret@shop.test:8443/a",
                "https://shop.test:8443/a",
            ),
            (
                "https://shop.test/cb#access_token=abc",
                "https://shop.test/cb",
            ),
            (
                "https://shop.test/#/orders/7?token=a",
                "https://shop.test/#/orders/7",
            ),
            (
                "https://shop.test/a?next=b#!/cart",
                "https://shop.test/a#!/cart",
            ),
            ("http://localhost:3000", "http://localhost:3000"),
            ("https://shop.test?token=a", "https://shop.test"),
            (
                "https://shop.test/a?to=https://x@y/z#/b",
                "https://shop.test/a#/b",
            ),
        ];
        for (raw, kept) in cases {
            assert_eq!(clean_address(raw).as_deref(), Some(kept), "{raw}");
        }
    }

    #[test]
    fn what_is_not_a_web_page_has_no_address() {
        for raw in [
            "",
            "missing value",
            "chrome://settings",
            "file:///Users/ana/plan.html",
            "about:blank",
            "javascript:alert(1)",
            "https://",
            "https://?a=1",
            "https://ana@/x",
            "https://a.test/x\u{0}",
        ] {
            assert_eq!(clean_address(raw), None, "{raw:?}");
        }
        assert_eq!(
            clean_address(&format!("https://a.test/{}", "a".repeat(MAX_ADDRESS))),
            None
        );
    }

    #[test]
    fn the_answer_of_a_browser_is_an_address_and_a_title() {
        let page = page_from("https://shop.test/cart?x=1\nCart:  two\nitems\n").unwrap();
        assert_eq!(page.address, "https://shop.test/cart");
        assert_eq!(page.title, "Cart: two items");
        assert_eq!(page_from("https://a.test/").unwrap().title, "");
        assert_eq!(page_from("missing value\nNew Tab"), None);
        assert_eq!(page_from(""), None);
    }

    #[test]
    fn every_browser_is_found_by_its_id_and_asked_in_its_words() {
        for browser in Browser::ALL {
            assert_eq!(Browser::from_bundle_id(browser.bundle_id()), Some(browser));
            assert!(browser.script().contains(browser.bundle_id()));
            assert_eq!(
                serde_json::to_value(browser).unwrap(),
                serde_json::json!(browser.key())
            );
        }
        assert_eq!(Browser::from_bundle_id("org.mozilla.firefox"), None);
        assert!(Browser::Safari.script().contains("current tab"));
        assert!(Browser::Dia.script().contains("active tab"));
    }

    #[test]
    fn the_system_is_one_short_line() {
        let display = Display {
            width: 1512.0,
            height: 982.0,
            scale: 2.0,
        };
        assert_eq!(
            system_line((26, 2), Some(display)),
            "macOS 26.2, 1512 × 982 @2x"
        );
        assert_eq!(system_line((14, 0), None), "macOS 14.0");
    }
}
