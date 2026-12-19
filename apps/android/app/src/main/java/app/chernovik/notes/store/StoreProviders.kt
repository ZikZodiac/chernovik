package app.chernovik.notes.store

data class Entitlement(
    val plan: Plan,
    val source: Source,
    val expiresAt: Long? = null,
) {
    enum class Plan {
        FREE,
        PRO,
    }

    enum class Source {
        NONE,
        LOCAL,
        SERVER,
    }
}

interface EntitlementProvider {
    suspend fun getEntitlement(): Entitlement

    fun subscribe(listener: (Entitlement) -> Unit): () -> Unit
}

enum class StoreOperationResult {
    COMPLETED,
    CANCELLED,
    UNAVAILABLE,
    FAILED,
}

interface BillingProvider {
    val isAvailable: Boolean

    suspend fun launchPurchase(productId: String): StoreOperationResult

    suspend fun restorePurchases(): StoreOperationResult
}

interface PushProvider {
    suspend fun register(): StoreOperationResult

    suspend fun unregister()
}

interface AppUpdateProvider {
    suspend fun checkForUpdate(): Boolean
}

interface ReviewPromptProvider {
    suspend fun requestReview(): Boolean
}

data class StoreServices(
    val entitlementProvider: EntitlementProvider,
    val billingProvider: BillingProvider,
    val pushProvider: PushProvider,
    val appUpdateProvider: AppUpdateProvider,
    val reviewPromptProvider: ReviewPromptProvider,
)
