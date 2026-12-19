package app.chernovik.notes.store

internal object NoOpStoreServices {
    fun create(): StoreServices = StoreServices(
        entitlementProvider = NoOpEntitlementProvider(),
        billingProvider = NoOpBillingProvider(),
        pushProvider = NoOpPushProvider(),
        appUpdateProvider = NoOpAppUpdateProvider(),
        reviewPromptProvider = NoOpReviewPromptProvider(),
    )
}

private class NoOpEntitlementProvider : EntitlementProvider {
    override suspend fun getEntitlement() = FREE_ENTITLEMENT

    override fun subscribe(listener: (Entitlement) -> Unit): () -> Unit {
        listener(FREE_ENTITLEMENT)
        return {}
    }
}

private class NoOpBillingProvider : BillingProvider {
    override val isAvailable = false

    override suspend fun launchPurchase(productId: String) = StoreOperationResult.UNAVAILABLE

    override suspend fun restorePurchases() = StoreOperationResult.UNAVAILABLE
}

private class NoOpPushProvider : PushProvider {
    override suspend fun register() = StoreOperationResult.UNAVAILABLE

    override suspend fun unregister() = Unit
}

private class NoOpAppUpdateProvider : AppUpdateProvider {
    override suspend fun checkForUpdate() = false
}

private class NoOpReviewPromptProvider : ReviewPromptProvider {
    override suspend fun requestReview() = false
}

private val FREE_ENTITLEMENT = Entitlement(
    plan = Entitlement.Plan.FREE,
    source = Entitlement.Source.NONE,
)
