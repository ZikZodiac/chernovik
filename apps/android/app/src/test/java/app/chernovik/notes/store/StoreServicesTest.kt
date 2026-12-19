package app.chernovik.notes.store

import android.content.ContextWrapper
import kotlinx.coroutines.runBlocking
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Test

class StoreServicesTest {
    @Test
    fun factoryCreatesServicesWithoutStoreSetup() {
        createStoreServices(ContextWrapper(null))
    }

    @Test
    fun noOpServicesReportUnavailableAndFreeEntitlement() = runBlocking {
        val services = createStoreServices(ContextWrapper(null))
        val entitlement = services.entitlementProvider.getEntitlement()
        var notifiedEntitlement: Entitlement? = null

        val unsubscribe = services.entitlementProvider.subscribe { notifiedEntitlement = it }
        unsubscribe()

        assertEquals(Entitlement.Plan.FREE, entitlement.plan)
        assertEquals(Entitlement.Source.NONE, entitlement.source)
        assertEquals(entitlement, notifiedEntitlement)
        assertFalse(services.billingProvider.isAvailable)
        assertEquals(
            StoreOperationResult.UNAVAILABLE,
            services.billingProvider.launchPurchase("pro"),
        )
        assertEquals(
            StoreOperationResult.UNAVAILABLE,
            services.billingProvider.restorePurchases(),
        )
        assertEquals(StoreOperationResult.UNAVAILABLE, services.pushProvider.register())
        services.pushProvider.unregister()
        assertFalse(services.appUpdateProvider.checkForUpdate())
        assertFalse(services.reviewPromptProvider.requestReview())
    }
}
