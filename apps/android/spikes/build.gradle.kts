import org.jetbrains.kotlin.gradle.dsl.JvmTarget

plugins {
    alias(libs.plugins.android.application)
}

android {
    namespace = "app.chernovik.spikes"
    compileSdk = 37
    compileSdkMinor = 2

    defaultConfig {
        applicationId = "app.chernovik.spikes"
        minSdk = 26
        targetSdk = 36
        versionCode = 1
        versionName = "0.1.0"
    }

    buildFeatures {
        buildConfig = false
    }

    sourceSets.named("main") {
        assets.directories.add("src/main/assets")
        assets.directories.add("build/generated/assets/spike")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

dependencies {
    implementation("org.jetbrains.kotlinx:kotlinx-coroutines-android:1.11.0")
    implementation("androidx.webkit:webkit:1.15.0")
    implementation("io.github.dokar3:quickjs-kt:1.1.4")
}

val repositoryRoot = layout.projectDirectory.dir("../../..")
val generatedAssets = layout.buildDirectory.dir("generated/assets/spike")

val buildCoreBundle = tasks.register<Exec>("buildCoreBundle") {
    group = "spikes"
    description = "Build the DOM-free core IIFE used by the headless-JS spike"
    workingDir(repositoryRoot)
    doFirst {
        generatedAssets.get().asFile.mkdirs()
    }
    commandLine(
        "pnpm",
        "--filter",
        "@chernovik/editor",
        "exec",
        "vite",
        "build",
        "--config",
        repositoryRoot.file("apps/android/spikes/vite.core.config.ts").asFile.absolutePath,
    )
}

val buildBenchmarkBundle = tasks.register<Exec>("buildBenchmarkBundle") {
    group = "spikes"
    description = "Build the shared Android/Node benchmark runner"
    dependsOn(buildCoreBundle)
    workingDir(repositoryRoot)
    commandLine(
        "pnpm",
        "--filter",
        "@chernovik/editor",
        "exec",
        "vite",
        "build",
        "--config",
        repositoryRoot.file("apps/android/spikes/vite.benchmark.config.ts").asFile.absolutePath,
    )
}

tasks.named("preBuild") {
    dependsOn(buildBenchmarkBundle)
}
