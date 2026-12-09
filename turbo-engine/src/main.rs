use anyhow::Result;
use lcode_turbo::{bench, gateway::TurboState};
use qrcode::QrCode;
use std::path::PathBuf;

#[tokio::main]
async fn main() -> Result<()> {
    let args: Vec<String> = std::env::args().collect();
    let sub = args.get(1).map(|s| s.as_str()).unwrap_or("daemon");

    match sub {
        "bench" => {
            let dir = args
                .get(2)
                .map(PathBuf::from)
                .unwrap_or_else(|| std::env::current_dir().unwrap_or_else(|_| PathBuf::from(".")));
            let report = bench::run_benchmarks(&dir).await?;
            if let Some(out_path) = args.get(3) {
                std::fs::write(out_path, serde_json::to_string_pretty(&report)?)?;
            }
            Ok(())
        }
        "pair" | "daemon" | _ => {
            let mut gateway_port: u16 = 31230;
            let mut upstream_port: u16 = 31231;
            let mut bind_host = "0.0.0.0".to_string();
            let mut print_qr = sub == "pair";

            let mut i = 2;
            while i < args.len() {
                match args[i].as_str() {
                    "--port" | "--gateway-port" => {
                        if let Some(v) = args.get(i + 1) {
                            gateway_port = v.parse().unwrap_or(31230);
                            i += 1;
                        }
                    }
                    "--upstream-port" => {
                        if let Some(v) = args.get(i + 1) {
                            upstream_port = v.parse().unwrap_or(31231);
                            i += 1;
                        }
                    }
                    "--host" => {
                        if let Some(v) = args.get(i + 1) {
                            bind_host = v.clone();
                            i += 1;
                        }
                    }
                    "--qr" => {
                        print_qr = true;
                    }
                    _ => {}
                }
                i += 1;
            }

            let state = TurboState::new(gateway_port, upstream_port)?;
            state
                .sync
                .clone()
                .spawn_udp_beacon("LemonCode Desktop".to_string());

            if print_qr {
                let snap = state.sync.get_config_snapshot();
                if let Some(url) = snap.pairingUrl {
                    println!("\n=== LemonCode Pro — 手机扫一扫极速同步项目 ===");
                    if let Ok(code) = QrCode::new(url.as_bytes()) {
                        let ascii = code
                            .render::<qrcode::render::unicode::Dense1x2>()
                            .dark_color(qrcode::render::unicode::Dense1x2::Light)
                            .light_color(qrcode::render::unicode::Dense1x2::Dark)
                            .build();
                        println!("{}", ascii);
                    }
                    println!("配对地址: {}\n", url);
                }
            }

            state.serve(&bind_host).await
        }
    }
}
