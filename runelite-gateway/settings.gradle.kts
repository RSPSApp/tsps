rootProject.name = "tsps-gateway"

// The headless test client decodes server packets with RSProx's revision-243 protocol module,
// which isn't published; build it from a pinned commit.
val rsproxCommit = "ff7f31d0ab2bb50f6d17955cbf714ef71923eafa"
val rsprox = file("build/rsprox")
if (!rsprox.resolve(".git").exists()) {
    exec { commandLine("git", "clone", "-q", "--filter=blob:none", "https://github.com/blurite/rsprox.git", rsprox.path) }
}
exec { commandLine("git", "-C", rsprox.path, "checkout", "-q", "--force", rsproxCommit) }
// RSProx asks for a JDK 11 toolchain. Build it with the gateway's 17, so one JDK is enough.
rsprox.resolve("build.gradle.kts").let { build ->
    val asked = "jvmToolchain(11)"
    val script = build.readText()
    check(asked in script) { "RSProx $rsproxCommit no longer has $asked in build.gradle.kts; update settings.gradle.kts" }
    build.writeText(script.replace(asked, "jvmToolchain(17)"))
}
includeBuild(rsprox) {
    dependencySubstitution {
        substitute(module("net.rsprox:osrs-243")).using(project(":protocol:osrs-243"))
        substitute(module("net.rsprox:protocol")).using(project(":protocol"))
        substitute(module("net.rsprox:cache-api")).using(project(":cache:cache-api"))
    }
}
