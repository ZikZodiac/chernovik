package app.chernovik.notes.store

import android.content.Context

fun createStoreServices(context: Context): StoreServices = NoOpStoreServices.create()
