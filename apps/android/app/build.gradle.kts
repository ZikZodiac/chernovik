import org.jetbrains.kotlin.gradle.dsl.JvmTarget

private object AndroidConfig {
    const val MIN_SDK = 26
}

plugins {
    alias(libs.plugins.android.application)
    alias(libs.plugins.kotlin.compose)
}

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
    }

    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }

    buildTypes {
        debug {
            applicationIdSuffix = ".debug"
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
    rustoreImplementation("com.google.android.gms:play-services-base:18.11.1")

    implementation(libs.androidx.core.ktx)
    implementation(libs.androidx.activity.compose)
    implementation(platform(libs.androidx.compose.bom))
    implementation(libs.androidx.compose.ui)
    implementation(libs.androidx.compose.material3)
    implementation(libs.androidx.lifecycle.runtime.ktx)

    debugImplementation(libs.androidx.compose.ui.tooling)
    androidTestImplementation(platform(libs.androidx.compose.bom))
    androidTestImplementation(libs.androidx.compose.ui.test.junit4)
    testImplementation(libs.junit)
}
