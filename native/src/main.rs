use std::io::{self, BufRead, Read, Write};
use tokei::{Config, LanguageType};

// One process per analyzer worker. Only decoded text crosses the pipe. The
// scanner owns all filesystem access, encoding detection and exclusion rules.
fn main() -> io::Result<()> {
    let config = Config::default();
    let mut input = io::stdin().lock();
    let mut output = io::stdout().lock();
    let mut header = String::new();
    loop {
        header.clear();
        if input.read_line(&mut header)? == 0 {
            return Ok(());
        }
        let (name, length) = header
            .trim_end()
            .split_once(' ')
            .ok_or(io::ErrorKind::InvalidData)?;
        let size = length
            .parse::<usize>()
            .map_err(|_| io::ErrorKind::InvalidData)?;
        let mut text = vec![0; size];
        input.read_exact(&mut text)?;
        let result = LanguageType::from_name(name).and_then(|language| {
            std::panic::catch_unwind(|| {
                let stats = language.parse_from_slice(&text, &config);
                // Tokei 15 already adds cell totals to the notebook itself.
                if language == LanguageType::Jupyter {
                    stats
                } else {
                    stats.summarise()
                }
            })
            .ok()
        });
        match result {
            Some(s) => writeln!(output, "{} {} {}", s.code, s.comments, s.blanks)?,
            None => writeln!(output, "error")?,
        }
        output.flush()?;
    }
}
