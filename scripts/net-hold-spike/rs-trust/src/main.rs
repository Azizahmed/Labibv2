fn main() {
    let url = std::env::args().nth(1).unwrap();
    match reqwest::blocking::get(&url) {
        Ok(r) => println!("OK {}", r.status().as_u16()),
        Err(e) => {
            let mut s = format!("{}", e);
            let mut src: Option<&dyn std::error::Error> = std::error::Error::source(&e);
            while let Some(x) = src { s.push_str(&format!(" | {}", x)); src = x.source(); }
            println!("ERR {}", s);
            std::process::exit(1);
        }
    }
}
