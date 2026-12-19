import "helpers"

fun onInternalMessage(in: InMessage) {
    calledHelper(1);
    applyTo(2, passedHelper);
}
