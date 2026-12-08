// Sin consola extra en la versión instalada.
#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    alphasavings_lib::run()
}
