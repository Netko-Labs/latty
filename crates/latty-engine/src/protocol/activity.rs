//! State reported by a terminal program. It never grants an action.
use serde::Serialize;

#[derive(Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Status {
    Idle,
    Working,
    Done,
    Blocked,
    Error,
    Clear,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Kind {
    Permission,
    Question,
    Auth,
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "lowercase")]
pub(crate) enum Progress {
    Working,
    Paused,
    Error,
    Clear,
}

#[derive(Debug, Serialize)]
pub(crate) struct Report {
    pub state: Status,
    pub kind: Option<Kind>,
    pub percent: Option<u8>,
    pub id: String,
    pub app: String,
    pub title: String,
    pub message: String,
}
