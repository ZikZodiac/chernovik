import org.jetbrains.kotlin.gradle.dsl.JvmTarget

private object AndroidConfig {
    const val MIN_SDK = 26
}

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
}

val benchSuffix = providers.gradleProperty("benchSuffix").orNull.orEmpty()

android {
    namespace = "app.chernovik.notes"
    compileSdk = 37
    compileSdkMinor = 2

    defaultConfig {
        applicationId = "app.chernovik.notes"
        minSdk = AndroidConfig.MIN_SDK
        targetSdk = 37
        versionCode = 1
        versionName = "0.1.0"
        testInstrumentationRunner = "androidx.test.runner.AndroidJUnitRunner"
    }

    flavorDimensions += "store"
    productFlavors {
        create("rustore") {
            dimension = "store"
            buildConfigField("String", "STORE", "\"rustore\"")
        }
        create("googlePlay") {
            dimension = "store"
            buildConfigField("String", "STORE", "\"google_play\"")
        }
    }

    buildFeatures {
        buildConfig = true
        compose = true
    }

    sourceSets.named("main") {
        kotlin.directories.add("../../../packages/tokens/generated/kotlin")
        assets.srcDir("build/generated/editor-assets")
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug$benchSuffix"
        }
        release {
            proguardFiles(
                getDefaultProguardFile("proguard-android-optimize.txt"),
                "proguard-rules.pro",
            )
        }
    }
}

kotlin {
    compilerOptions {
        jvmTarget.set(JvmTarget.JVM_17)
    }
}

dependencies {
    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.lifecycle.runtime.ktx)
    implementation(libs.androidx.webkit)

    debugImplementation(libs.androidx.compose.ui.tooling)
    androidTestImplementation(platform(libs.androidx.compose.bom))
    androidTestImplementation(libs.androidx.compose.ui.test.junit4)
    testImplementation(libs.junit)
}

val syncEditorAssets by tasks.registering(Exec::class) {
    group = "build"
    description = "Build editor-host and copy its dist assets for Android"
    val repositoryRoot = layout.projectDirectory.dir("../../..")
    workingDir(repositoryRoot)
    doFirst {
        layout.projectDirectory.dir("build/generated/editor-assets/editor-assets").asFile.mkdirs()
    }
    commandLine(
        "sh",
        "-lc",
        "command -v pnpm >/dev/null 2>&1 || { echo 'pnpm not found; install pnpm 12.29.0' >&2; exit 1; }; pnpm --filter @chernovik/editor-host build || { echo 'editor-host build failed' >&2; exit 1; }; cp -R packages/editor-host/dist/. apps/android/app/build/generated/editor-assets/editor-assets/",
    )
}

tasks.named("preBuild") {
    dependsOn(syncEditorAssets)
}
