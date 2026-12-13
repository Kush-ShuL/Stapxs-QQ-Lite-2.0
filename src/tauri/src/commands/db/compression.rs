use serde::{Deserialize, Serialize};
use std::io::{self, ErrorKind};

#[derive(Clone, Copy, Debug, Default, Deserialize, Serialize, PartialEq, Eq)]
#[serde(rename_all = "lowercase")]
pub enum Compression {
    #[default]
    Zstd,
    Lz4,
}

impl Compression {
    // The page size is fixed. A full-length blob is an incompressible page,
    // otherwise the first byte identifies the codec, independently of settings.
    pub fn encode_page(self, bytes: &[u8]) -> io::Result<Vec<u8>> {
        let (tag, compressed) = match self {
            Self::Zstd => (1, zstd::bulk::compress(bytes, 3)?),
            Self::Lz4 => (2, lz4_flex::block::compress(bytes)),
        };
        if compressed.len() + 1 >= bytes.len() {
            return Ok(bytes.to_vec());
        }
        let mut result = Vec::with_capacity(compressed.len() + 1);
        result.push(tag);
        result.extend_from_slice(&compressed);
        Ok(result)
    }

    pub fn decode_page(blob: Vec<u8>, size: usize) -> io::Result<Vec<u8>> {
        if blob.len() == size {
            return Ok(blob);
        }
        let bytes = match blob.as_slice() {
            [1, data @ ..] => zstd::bulk::decompress(data, size)?,
            [2, data @ ..] => {
                lz4_flex::block::decompress(data, size).map_err(|_| ErrorKind::InvalidData)?
            }
            _ => return Err(ErrorKind::InvalidData.into()),
        };
        if bytes.len() != size {
            return Err(ErrorKind::InvalidData.into());
        }
        Ok(bytes)
    }
}
