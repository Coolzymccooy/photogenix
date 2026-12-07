//! Extension boundary reserved for local ONNX Runtime (`ort`) inference in Releases 4–5
//! (subject/people masks, face landmarks, culling blur/blink, likeness embeddings).
//! No models or ONNX runtime weights are bundled in Release 1.

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "snake_case")]
pub enum LocalAiCapability {
    SubjectMask,
    FaceLandmarks,
    FaceEmbedding,
    BlurScore,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
pub struct LocalAiStatus {
    pub backend: String,
    pub ort_enabled: bool,
    pub capabilities: Vec<LocalAiCapability>,
}

/// Trait implemented by future `ort` (ONNX Runtime) providers without coupling core pixel math.
pub trait LocalAiBackend: Send + Sync {
    fn status(&self) -> LocalAiStatus;
}

#[derive(Debug, Default)]
pub struct NoopLocalAiBackend;

impl LocalAiBackend for NoopLocalAiBackend {
    fn status(&self) -> LocalAiStatus {
        LocalAiStatus {
            backend: "none".to_string(),
            ort_enabled: cfg!(feature = "local-ai-ort"),
            capabilities: Vec::new(),
        }
    }
}
